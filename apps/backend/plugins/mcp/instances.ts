// Adapted from pi/apps/p2/plugins/mcp/instances.ts (MIT).
// The MCP supervisor, a native of the server's MCP data: one client per instance the placement needs, started when a
// lease first needs it and closed when nothing needs it any more (a shared instance stays while its server is
// enabled). A lost connection reconnects with backoff, keeping its tools listed; a server's tool-list change refreshes
// its tools.
import {
  type AuthProvider,
  type CallToolResult,
  McpAuthRequiredError,
  McpClient,
  type McpTransport,
  StdioTransport,
  StreamableHttpTransport,
  type Tool,
} from "@earendil-works/pi-mcp";
import { McpOAuthAuthorizationRequiredError } from "@earendil-works/pi-mcp/oauth";
import { domainError } from "@alex/app/v1";
import { expandVariables } from "./config.ts";
import type { Instance, McpTool } from "./contract.ts";
import type { InstanceSpec, OAuthServer, Placement } from "./placement.ts";

/** How Alex names itself to MCP servers (`initialize`'s `clientInfo`). */
const CLIENT_INFO = { name: "alex", version: "1.0.0" };

/** Reconnect waits: the first, the cap of their doubling, and how long a connection lasts to start over at the first. */
export type Backoff = {
  readonly firstMs: number;
  readonly maxMs: number;
  readonly stableMs: number;
};

/** The auth provider of an HTTP server that signs in with OAuth. */
export type AuthProviders = (server: OAuthServer) => AuthProvider;

/** What an instance lists before its server answers: its tools and instructions as last listed. */
export type Seed = {
  readonly tools: readonly McpTool[];
  readonly instructions?: string;
};

/** The running instances; subscribers hear of every change of what `list` returns. */
export class Instances {
  readonly #backoff: Backoff;
  /** Tools and instructions last listed per instance ID (a reload's previous supervisor's). */
  readonly #seed: ReadonlyMap<string, Seed>;
  readonly #auth: AuthProviders;
  readonly #running = new Map<string, Connection>();
  readonly #listeners = new Set<() => void>();
  #closed = false;

  constructor(
    backoff: Backoff,
    seed: readonly Instance[],
    auth: AuthProviders,
  ) {
    this.#backoff = backoff;
    this.#seed = new Map(
      seed.map(({ id, tools, instructions }) => [
        id,
        { tools, ...(instructions === undefined ? {} : { instructions }) },
      ]),
    );
    this.#auth = auth;
  }

  /** `listener` is called after every change of `list`; the result stops it. */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Starts the instances `placement`'s leases use and closes the others, except shared ones still configured. */
  reconcile(placement: Placement): void {
    if (this.#closed) return;
    const needed = new Set([
      ...[...placement.leases.values()].flatMap((used) => [...used.values()]),
      ...placement.kept,
    ]);
    let changed = false;
    for (const [id, connection] of this.#running)
      if (!needed.has(id)) {
        this.#running.delete(id);
        void connection.close();
        changed = true;
      }
    for (const [id, spec] of placement.instances) {
      const running = this.#running.get(id);
      // The description isn't part of the ID: a copy edit updates what the instance shows without a restart.
      if (running !== undefined) changed = running.describe(spec) || changed;
      else if (needed.has(id)) {
        const connection = new Connection(
          spec,
          this.#auth,
          this.#backoff,
          this.#seed.get(id) ?? { tools: [] },
          () => this.#changed(),
        );
        this.#running.set(id, connection);
        connection.start();
        changed = true;
      }
    }
    if (changed) this.#changed();
  }

  /** The instances as the owner sees them, by server name, then ID. */
  list(): Instance[] {
    return [...this.#running.values()]
      .map((connection) => connection.view())
      .sort((a, b) => order(a.server, b.server) || order(a.id, b.id));
  }

  /** Calls `tool` on instance `id`; throws while it isn't connected. */
  async call(
    id: string,
    tool: string,
    args: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<CallToolResult> {
    const connection = this.#running.get(id);
    if (connection === undefined)
      throw domainError("mcp_not_connected", "This MCP server isn't running");
    return await connection.call(tool, args, signal);
  }

  /** Connects every instance of `server` again now, their backoff reset. */
  restart(server: string): void {
    for (const connection of this.#running.values())
      if (connection.server === server) connection.restart();
  }

  /** Closes every instance (stdio servers get MCP's shutdown: stdin closed, then killed). */
  async close(): Promise<void> {
    this.#closed = true;
    const connections = [...this.#running.values()];
    this.#running.clear();
    await Promise.allSettled(connections.map((c) => c.close()));
  }

  #changed(): void {
    for (const listener of [...this.#listeners]) listener();
  }
}

const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** How much of a stdio server's stderr its error shows. */
const STDERR_TAIL_CHARS = 2000;

/** Where one connection is: not trying, connecting, connected, waiting to reconnect, or closed. */
type State =
  | { readonly kind: "idle" }
  | { readonly kind: "connecting"; readonly client: McpClient }
  | {
      readonly kind: "connected";
      readonly client: McpClient;
      readonly since: number;
    }
  | { readonly kind: "waiting"; readonly timer: ReturnType<typeof setTimeout> }
  | { readonly kind: "closed" };

/** Why the last attempt failed: the message, and the end of a stdio server's stderr. */
type Failure = { readonly message: string; readonly stderr?: string };

const SIGN_IN_NEEDED: Failure = { message: "This server needs a sign-in" };

/** One instance: its connection state, and its status, failure and tools as listed. */
class Connection {
  #spec: InstanceSpec;
  readonly #auth: AuthProviders;
  readonly #backoff: Backoff;
  readonly #changed: () => void;
  #state: State = { kind: "idle" };
  #status: Instance["status"] = "starting";
  #failure: Failure | undefined;
  #tools: readonly McpTool[];
  #instructions: string | undefined;
  #delayMs: number;

  constructor(
    spec: InstanceSpec,
    auth: AuthProviders,
    backoff: Backoff,
    seed: Seed,
    changed: () => void,
  ) {
    this.#spec = spec;
    this.#auth = auth;
    this.#backoff = backoff;
    this.#tools = seed.tools;
    this.#instructions = seed.instructions;
    this.#changed = changed;
    this.#delayMs = backoff.firstMs;
  }

  /** Takes `spec`'s description; whether it changed. */
  describe(spec: InstanceSpec): boolean {
    if (spec.description === this.#spec.description) return false;
    this.#spec = { ...this.#spec, description: spec.description };
    return true;
  }

  get server(): string {
    return this.#spec.server;
  }

  start(): void {
    void this.#connect();
  }

  view(): Instance {
    const { id, server, conversation, connect, description } = this.#spec;
    const failure = this.#failure;
    return {
      id,
      server,
      conversation,
      oauth: connect.kind === "http" && connect.oauth !== undefined,
      status: this.#status,
      ...(failure === undefined
        ? {}
        : {
            error: failure.stderr
              ? `${failure.message}\n${failure.stderr}`
              : failure.message,
          }),
      tools: [...this.#tools],
      ...(this.#instructions === undefined
        ? {}
        : { instructions: this.#instructions }),
      ...(description === undefined ? {} : { description }),
    };
  }

  /** The error says why it isn't connected, never the server's stderr (the model reads it). */
  async call(
    tool: string,
    args: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<CallToolResult> {
    const { server } = this.#spec;
    const signInNeeded = () =>
      domainError(
        "mcp_sign_in",
        `MCP server "${server}" needs a sign-in: ask the user to sign in from Settings, MCP servers`,
      );
    if (this.#status === "sign-in") throw signInNeeded();
    const state = this.#state;
    if (state.kind !== "connected") {
      const why =
        this.#failure === undefined ? "" : `: ${this.#failure.message}`;
      throw domainError(
        "mcp_not_connected",
        `MCP server "${server}" isn't connected${why}`,
      );
    }
    try {
      return await state.client.callTool(tool, args, {
        signal,
        ...(this.#spec.timeoutMs === undefined
          ? {}
          : { timeoutMs: this.#spec.timeoutMs }),
      });
    } catch (error) {
      // A restart meanwhile (a sign-in that just finished) decides on its own.
      if (!this.#needsSignIn(error) || this.#state !== state) throw error;
      void this.#stop();
      this.#show("sign-in", SIGN_IN_NEEDED);
      throw signInNeeded();
    }
  }

  restart(): void {
    if (this.#state.kind === "closed") return;
    void this.#stop();
    this.#delayMs = this.#backoff.firstMs;
    void this.#connect();
  }

  async close(): Promise<void> {
    const closing = this.#stop();
    this.#state = { kind: "closed" };
    await closing;
  }

  /** Ends what the state holds (a connect under way, a client, a timer) and goes idle. */
  #stop(): Promise<void> {
    const state = this.#state;
    this.#state = { kind: "idle" };
    switch (state.kind) {
      case "connecting":
      case "connected":
        return state.client.close().catch(() => {});
      case "waiting":
        clearTimeout(state.timer);
        return Promise.resolve();
      default:
        return Promise.resolve();
    }
  }

  async #connect(): Promise<void> {
    this.#show("starting", this.#failure);
    const { connect, timeoutMs } = this.#spec;
    const client = new McpClient({
      ...CLIENT_INFO,
      ...(timeoutMs === undefined ? {} : { requestTimeoutMs: timeoutMs }),
      ...(connect.kind === "stdio" && connect.roots.length
        ? { roots: connect.roots.map((uri) => ({ uri })) }
        : {}),
    });
    const state: State = { kind: "connecting", client };
    this.#state = state;
    let transport: McpTransport | undefined;
    try {
      transport = this.#transport();
      const opened = transport;
      // Only a connection that was up is lost; a failed connect closes its client too.
      client.onClose(() => {
        if (this.#state.kind === "connected" && this.#state.client === client)
          this.#lost(opened);
      });
      client.onNotification(
        "notifications/tools/list_changed",
        () => void this.#refresh(client),
      );
      await client.connect(transport);
      const tools = await client.listTools();
      // Closed or restarted meanwhile: that already closed this client.
      if (this.#state !== state) return;
      this.#state = { kind: "connected", client, since: Date.now() };
      this.#tools = tools.map(toolOf);
      this.#instructions = client.instructions?.trim() || undefined;
      this.#show("connected", undefined);
    } catch (error) {
      await client.close().catch(() => {});
      if (this.#state === state) this.#failed(error, transport);
    }
  }

  /** The transport of this instance, not started yet. */
  #transport(): McpTransport {
    const { connect } = this.#spec;
    const expand = (values: Readonly<Record<string, string>>) =>
      Object.fromEntries(
        Object.entries(values).map(([k, v]) => [k, expandVariables(v)]),
      );
    if (connect.kind === "stdio")
      return new StdioTransport({
        command: connect.command,
        args: connect.args,
        cwd: connect.cwd,
        env: expand(connect.env),
        stderr: "pipe",
      });
    return new StreamableHttpTransport({
      url: connect.url,
      headers: expand(connect.headers),
      ...(connect.oauth === undefined
        ? {}
        : { authProvider: this.#auth(connect.oauth) }),
    });
  }

  /** A connect failed: wait for a sign-in (an OAuth server without usable tokens), or try again after the backoff. */
  #failed(error: unknown, transport: McpTransport | undefined): void {
    if (this.#needsSignIn(error)) {
      this.#state = { kind: "idle" };
      this.#show("sign-in", SIGN_IN_NEEDED);
      return;
    }
    this.#show("failed", failureOf(error, transport));
    this.#wait();
  }

  #needsSignIn(error: unknown): boolean {
    const { connect } = this.#spec;
    return (
      connect.kind === "http" &&
      connect.oauth !== undefined &&
      (error instanceof McpAuthRequiredError ||
        error instanceof McpOAuthAuthorizationRequiredError)
    );
  }

  /** The connection dropped (a stdio server exited, say): reconnect after the backoff, tools still listed. */
  #lost(transport: McpTransport): void {
    if (
      this.#state.kind === "connected" &&
      Date.now() - this.#state.since >= this.#backoff.stableMs
    )
      this.#delayMs = this.#backoff.firstMs;
    this.#show(
      "starting",
      failureOf(new Error("The connection was lost"), transport),
    );
    this.#wait();
  }

  #wait(): void {
    const timer = setTimeout(() => {
      if (this.#state === state) void this.#connect();
    }, this.#delayMs);
    timer.unref();
    const state: State = { kind: "waiting", timer };
    this.#state = state;
    this.#delayMs = Math.min(this.#delayMs * 2, this.#backoff.maxMs);
  }

  async #refresh(client: McpClient): Promise<void> {
    try {
      const tools = await client.listTools();
      if (this.#state.kind !== "connected" || this.#state.client !== client)
        return;
      this.#tools = tools.map(toolOf);
      this.#changed();
    } catch (error) {
      console.error(
        `mcp: refreshing the tools of "${this.#spec.server}" failed:`,
        error,
      );
    }
  }

  #show(status: Instance["status"], failure: Failure | undefined): void {
    this.#status = status;
    this.#failure = failure;
    this.#changed();
  }
}

/** A tool as instances list it: plain JSON, without the fields Alex doesn't use. */
function toolOf(tool: Tool): McpTool {
  return {
    name: tool.name,
    ...(tool.title === undefined ? {} : { title: tool.title }),
    ...(tool.description === undefined
      ? {}
      : { description: tool.description }),
    // A tool list arrives as JSON.
    inputSchema: tool.inputSchema as McpTool["inputSchema"],
    ...(tool.outputSchema === undefined
      ? {}
      : { outputSchema: tool.outputSchema as McpTool["inputSchema"] }),
    ...(tool.annotations === undefined
      ? {}
      : { annotations: tool.annotations as McpTool["inputSchema"] }),
  };
}

/** `error`'s message, and the end of a stdio server's stderr. */
function failureOf(
  error: unknown,
  transport: McpTransport | undefined,
): Failure {
  const message = error instanceof Error ? error.message : String(error);
  const stderr =
    transport instanceof StdioTransport
      ? transport.stderr.trim().slice(-STDERR_TAIL_CHARS)
      : "";
  return stderr ? { message, stderr } : { message };
}
