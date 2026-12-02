// Adapted from pi/apps/p2/plugins/mcp/sign-in.ts and credentials.ts (MIT).
// MCP OAuth sign-ins, a native of the server's MCP data: the auth provider every OAuth HTTP connection sends its
// tokens with, and the sign-in flows, one per server at a time. A flow redirects the browser either to a loopback
// callback server on this computer (the browser runs here) or to Alex's own `/mcp/callback` route (the browser reaches
// Alex through a public URL); the final redirect URL pasted by the owner always completes it too. Flows live in memory:
// a restart forgets them, the stored tokens stay. Tokens never leave the server.
import { randomUUID } from "node:crypto";
import { mcpNamespace } from "@earendil-works/pi-mcp";
import {
  completeMcpSignIn,
  createMcpAuthProvider,
  listenForLoopbackSignIn,
  type McpAuthorizationResponse,
  type McpAuthProvider,
  type McpOAuthServerStore,
  type McpOAuthSettings,
  type McpOAuthState,
  type McpSignInOptions,
  type McpSignInRedirect,
  type OAuthCallbackPage,
  type OAuthCallbackServer,
  type OAuthChallenge,
  responseFromRedirectUrl,
  startMcpSignIn,
} from "@earendil-works/pi-mcp/oauth";
import { domainError, invalid } from "@alex/app/v1";
import type { SignIn } from "./contract.ts";
import type { OAuthServer } from "./placement.ts";

/** Where the stored OAuth state of each server lives (the server's MCP data table). */
export type TokenStore = {
  load(server: string): Promise<McpOAuthState | undefined>;
  /** Saves `state` only if `current()` still holds in the saving transaction. */
  save(
    server: string,
    state: McpOAuthState,
    current: () => boolean,
  ): Promise<void>;
  remove(server: string): Promise<void>;
};

/** Where a sign-in's browser step returns: a loopback callback here, or Alex's callback route at `url`. */
export type SignInRedirect =
  | { readonly kind: "loopback" }
  | { readonly kind: "route"; readonly url: string };

export type SignInStart =
  | { readonly kind: "authorized" }
  | { readonly kind: "redirect"; readonly url: string };

/** One sign-in under way (or failed, kept for the owner to see until replaced or dismissed). */
type Flow = {
  readonly id: string;
  readonly server: OAuthServer;
  readonly options: McpSignInOptions;
  readonly authorization: McpSignInRedirect;
  readonly callback: OAuthCallbackServer | undefined;
  readonly timer: ReturnType<typeof setTimeout>;
  /** The server's credential generation when it began. */
  readonly generation: number;
  status: "waiting" | "completing" | "failed";
  error?: string;
};

const CLIENT_NAME = "Alex";

/** The auth providers and sign-in flows; subscribers hear of every change of `list`. */
export class SignIns {
  readonly #tokens: TokenStore;
  /** What the sign-ins do once a server's credentials changed (signed in or out): reconnect its instances. */
  readonly #changed: (server: string) => void;
  readonly #timeoutMs: number;
  readonly #challenges = new Map<string, OAuthChallenge>();
  readonly #flows = new Map<string, Flow>();
  readonly #refreshing = new Map<string, Promise<unknown>>();
  /**
   * Each server's credential generation: signing out, removing or editing the server raises it, and a store made
   * before then saves nothing, so an exchange or refresh still running can't bring old credentials back.
   */
  readonly #generations = new Map<string, number>();
  /** Loopback callbacks still closing, by server. */
  readonly #closing = new Map<string, Promise<void>>();
  readonly #listeners = new Set<() => void>();

  constructor(
    tokens: TokenStore,
    changed: (server: string) => void,
    timeoutMs: number,
  ) {
    this.#tokens = tokens;
    this.#changed = changed;
    this.#timeoutMs = timeoutMs;
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  list(): SignIn[] {
    return [...this.#flows.values()]
      .map((flow) => ({
        id: flow.id,
        server: flow.server.name,
        via:
          flow.callback === undefined
            ? ("route" as const)
            : ("loopback" as const),
        // Completing is still waiting to the owner: a paste meanwhile is refused as for any finished flow.
        status:
          flow.status === "failed" ? ("failed" as const) : ("waiting" as const),
        ...(flow.error === undefined ? {} : { error: flow.error }),
      }))
      .sort((a, b) => (a.server < b.server ? -1 : a.server > b.server ? 1 : 0));
  }

  /** The auth provider of `server`'s connections: stored tokens, refreshed; never a browser step. */
  authProvider(server: OAuthServer): McpAuthProvider {
    return createMcpAuthProvider({
      serverUrl: server.url,
      store: this.#store(server),
      settings: () => settingsOf(server),
      onChallenge: (challenge) => this.#challenges.set(server.name, challenge),
      clientName: CLIENT_NAME,
    });
  }

  /** Begins a sign-in to `server`, replacing its current one. A pre-registered client always uses loopback. */
  async begin(
    server: OAuthServer,
    redirect: SignInRedirect,
  ): Promise<SignInStart> {
    const settings = settingsOf(server);
    // The server's previous sign-in ends first: its loopback callback may hold the port this one listens on.
    const previous = this.#flows.get(server.name);
    if (previous !== undefined) {
      this.#drop(previous);
      this.#notify();
    }
    await this.#closing.get(server.name);
    const generation = this.#generations.get(server.name) ?? 0;
    const store = this.#store(server);
    const listening =
      redirect.kind === "route" && settings.clientId === undefined
        ? { redirectUrl: redirect.url, callback: undefined }
        : await listenForLoopbackSignIn({
            serverUrl: server.url,
            store,
            settings,
            renderPage: (page) => callbackPage(server.name, page),
          });
    const challenge = this.#challenges.get(server.name);
    const options: McpSignInOptions = {
      serverUrl: server.url,
      store,
      settings,
      redirectUrl: listening.redirectUrl,
      ...(challenge === undefined ? {} : { challenge }),
      clientName: CLIENT_NAME,
    };
    let start: Awaited<ReturnType<typeof startMcpSignIn>>;
    try {
      start = await startMcpSignIn(options);
    } catch (error) {
      await listening.callback?.close().catch(() => {});
      throw error;
    }
    const replaced = this.#flows.get(server.name);
    if (replaced !== undefined) this.#drop(replaced);
    if (start.kind === "authorized") {
      await listening.callback?.close().catch(() => {});
      this.#notify();
      this.#changed(server.name);
      return { kind: "authorized" };
    }
    const flow: Flow = {
      id: randomUUID(),
      server,
      options,
      authorization: start,
      callback: listening.callback,
      timer: setTimeout(
        () =>
          this.#fail(flow, new Error("The sign-in expired; start it again")),
        this.#timeoutMs,
      ),
      status: "waiting",
      generation,
    };
    flow.timer.unref();
    this.#flows.set(server.name, flow);
    flow.callback
      ?.waitForCallback(start.state, new URL(start.redirectUrl).pathname)
      .then(
        (response) => this.#finish(flow, response),
        (error: unknown) => this.#fail(flow, error),
      )
      .catch(() => {});
    this.#notify();
    return { kind: "redirect", url: start.authorizationUrl };
  }

  /** Completes the route sign-in whose `state` the authorization response carries; the result names its server. */
  async complete(
    response: { state: string } & (
      | { kind: "code"; code: string; iss?: string }
      | { kind: "error"; error: string }
    ),
  ): Promise<{ server: string }> {
    const flow = [...this.#flows.values()].find(
      (f) =>
        f.callback === undefined &&
        f.status === "waiting" &&
        f.authorization.state === response.state,
    );
    if (flow === undefined) throw unknownSignIn();
    if (response.kind === "error") {
      this.#fail(flow, new Error(response.error));
      throw domainError("mcp_sign_in", response.error);
    }
    await this.#finish(flow, {
      code: response.code,
      state: response.state,
      ...(response.iss ? { iss: response.iss } : {}),
    });
    return { server: flow.server.name };
  }

  /** Completes sign-in `id` with the final redirect URL the owner copied from the browser. */
  async paste(id: string, redirectUrl: string): Promise<void> {
    const flow = this.#byId(id);
    if (flow?.status !== "waiting") throw unknownSignIn();
    let response: McpAuthorizationResponse;
    try {
      response = responseFromRedirectUrl(redirectUrl, flow.authorization);
    } catch (error) {
      throw invalid("args", messageOf(error));
    }
    await this.#finish(flow, response);
  }

  cancel(id: string): void {
    const flow = this.#byId(id);
    if (flow === undefined) return;
    this.#drop(flow);
    this.#notify();
  }

  /**
   * Fences what's running for `server`: its sign-in ends, and exchanges and refreshes started before save nothing.
   * Call it in the transaction that changes the server's configuration or tokens.
   */
  invalidate(server: string): void {
    this.#generations.set(server, (this.#generations.get(server) ?? 0) + 1);
    const flow = this.#flows.get(server);
    if (flow !== undefined) {
      this.#drop(flow);
      this.#notify();
    }
  }

  /** Forgets `server`'s tokens and ends its sign-in; its instances reconnect, without them. */
  async signOut(server: string): Promise<void> {
    this.invalidate(server);
    await this.#tokens.remove(server);
    this.#changed(server);
  }

  async close(): Promise<void> {
    const flows = [...this.#flows.values()];
    this.#flows.clear();
    await Promise.allSettled(
      flows.map((flow) => {
        clearTimeout(flow.timer);
        return flow.callback?.close();
      }),
    );
  }

  /** The stored state of `server`, only while it is for the server's URL (an edited URL starts over). */
  #store(server: OAuthServer): McpOAuthServerStore {
    const key = keyOf(server);
    const generation = this.#generations.get(server.name) ?? 0;
    const current = () =>
      (this.#generations.get(server.name) ?? 0) === generation;
    return {
      load: async () => {
        const state = await this.#tokens.load(server.name);
        return state !== undefined &&
          keyOf({ ...server, url: state.serverUrl }) === key
          ? state
          : undefined;
      },
      save: (state) => this.#tokens.save(server.name, state, current),
      withRefreshLock: async (fn) => {
        // One Alex server per home: a lock in this process suffices.
        const previous = this.#refreshing.get(key) ?? Promise.resolve();
        const run = previous.catch(() => {}).then(fn);
        this.#refreshing.set(key, run);
        try {
          return await run;
        } finally {
          if (this.#refreshing.get(key) === run) this.#refreshing.delete(key);
        }
      },
    };
  }

  #byId(id: string): Flow | undefined {
    return [...this.#flows.values()].find((flow) => flow.id === id);
  }

  async #finish(flow: Flow, response: McpAuthorizationResponse): Promise<void> {
    if (flow.status !== "waiting" || this.#flows.get(flow.server.name) !== flow)
      throw unknownSignIn();
    flow.status = "completing";
    try {
      await completeMcpSignIn({
        ...flow.options,
        authorization: flow.authorization,
        response,
      });
    } catch (error) {
      this.#fail(flow, error);
      throw domainError("mcp_sign_in", messageOf(error));
    }
    // Signed out, removed or edited meanwhile: the tokens weren't saved.
    if ((this.#generations.get(flow.server.name) ?? 0) !== flow.generation)
      throw domainError("mcp_sign_in", "The sign-in was cancelled");
    if (this.#flows.get(flow.server.name) === flow) {
      this.#drop(flow);
      this.#notify();
    }
    this.#changed(flow.server.name);
  }

  #fail(flow: Flow, error: unknown): void {
    if (this.#flows.get(flow.server.name) !== flow || flow.status === "failed")
      return;
    flow.status = "failed";
    flow.error = messageOf(error);
    clearTimeout(flow.timer);
    this.#close(flow);
    this.#notify();
  }

  #drop(flow: Flow): void {
    if (this.#flows.get(flow.server.name) === flow)
      this.#flows.delete(flow.server.name);
    clearTimeout(flow.timer);
    this.#close(flow);
  }

  /** Closes `flow`'s loopback callback; the server's next sign-in waits for it. */
  #close(flow: Flow): void {
    if (flow.callback === undefined) return;
    const closing = flow.callback.close().catch(() => {});
    this.#closing.set(flow.server.name, closing);
    void closing.then(() => {
      if (this.#closing.get(flow.server.name) === closing)
        this.#closing.delete(flow.server.name);
    });
  }

  #notify(): void {
    for (const listener of [...this.#listeners]) listener();
  }
}

const unknownSignIn = () =>
  domainError("mcp_sign_in", "This sign-in is unknown, finished or expired");

function settingsOf({ config }: OAuthServer): McpOAuthSettings {
  if (config === undefined) return {};
  return {
    ...(config.clientId === undefined ? {} : { clientId: config.clientId }),
    ...(config.callbackPort === undefined
      ? {}
      : { callbackPort: config.callbackPort }),
    ...(config.scope === undefined ? {} : { scope: config.scope }),
  };
}

/** A server's key for its tokens, as pi's: its namespace and URL. */
function keyOf(server: { name: string; url: string }): string {
  return `${mcpNamespace(server.name)}|${String(new URL(server.url))}`;
}

function callbackPage(server: string, page: OAuthCallbackPage): string {
  return page.ok
    ? resultPage(`Signed in to ${server}`, "You can close this page.")
    : resultPage(
        `Couldn't sign in to ${server}`,
        page.details ? `${page.message} ${page.details}` : page.message,
      );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** A plain page saying `title`, then `message`. */
export function resultPage(title: string, message: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;color:#222}@media(prefers-color-scheme:dark){body{background:#111;color:#ddd}}</style>
</head><body><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p></body></html>`;
}

function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ] ?? char,
  );
}
