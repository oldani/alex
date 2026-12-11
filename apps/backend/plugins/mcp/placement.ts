// Adapted from pi/apps/p2/plugins/mcp/placement.ts (MIT).
// Which instances run and which leases share them: for every conversation's lease, the enabled servers it uses, one
// process or connection per conversation, or one for everybody (`shared`), each with how it connects. An instance's
// ID is a hash of its server, its owner (a conversation, or none) and its configuration, so equal leases share one
// and an edit replaces it.
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { ConversationId } from "@alex/app/v1";
import type { McpOAuthConfig } from "@earendil-works/pi-mcp";
import { entryOf, signsIn, type ServerRow } from "./config.ts";
import type { Lease } from "./leases.ts";

/** An HTTP server that signs in with OAuth: its name, URL and the client settings of its `oauth` entry. */
export type OAuthServer = {
  readonly name: string;
  readonly url: string;
  readonly config: McpOAuthConfig | undefined;
};

/** How an instance connects: a program on this computer, or an HTTP server. */
export type Connect =
  | {
      readonly kind: "stdio";
      readonly command: string;
      readonly args: readonly string[];
      /** Values may hold `${NAME}`, expanded when it starts. */
      readonly env: Readonly<Record<string, string>>;
      readonly cwd: string;
      /** `file://` URLs offered as the client's roots: the conversation's folder. */
      readonly roots: readonly string[];
    }
  | {
      readonly kind: "http";
      readonly url: string;
      readonly headers: Readonly<Record<string, string>>;
      readonly oauth: OAuthServer | undefined;
    };

/** One instance to run. Equal configuration and owner give an equal ID. */
export type InstanceSpec = {
  readonly id: string;
  readonly server: string;
  /** The conversation it serves; null: every conversation. */
  readonly conversation: ConversationId | null;
  readonly connect: Connect;
  /** Per-request timeout, in milliseconds. */
  readonly timeoutMs: number | undefined;
  readonly description: string | undefined;
};

/** What the leases need: the instances, which each conversation uses by server name, and those that always run. */
export type Placement = {
  readonly instances: ReadonlyMap<string, InstanceSpec>;
  readonly leases: ReadonlyMap<ConversationId, ReadonlyMap<string, string>>;
  /** Shared instances of enabled servers: they run while configured, leased or not. */
  readonly kept: ReadonlySet<string>;
};

/** The instances `servers` and `leases` need. */
export function place(
  servers: readonly ServerRow[],
  leases: readonly Lease[],
): Placement {
  const instances = new Map<string, InstanceSpec>();
  const kept = new Set<string>();
  const enabled = servers.filter((s) => s.enabled);
  for (const server of enabled)
    if (server.config.shared) {
      const spec = specOf(server, undefined);
      kept.add(spec.id);
      instances.set(spec.id, spec);
    }
  const placed = new Map<ConversationId, Map<string, string>>();
  for (const lease of leases) {
    const used = new Map<string, string>();
    for (const server of enabled) {
      const spec = specOf(server, lease);
      instances.set(spec.id, spec);
      used.set(server.name, spec.id);
    }
    placed.set(lease.conversation, used);
  }
  return { instances, leases: placed, kept };
}

/** The instance of `server` that `lease` uses (shared: everybody's, `lease` unused). */
function specOf(server: ServerRow, lease: Lease | undefined): InstanceSpec {
  const { config } = server;
  const owner = config.shared ? undefined : lease;
  const base = owner?.cwd ?? null;
  const connect: Connect =
    config.kind === "stdio"
      ? {
          kind: "stdio",
          command: expandHome(config.command),
          args: config.args.map(expandHome),
          env: Object.fromEntries(config.env.map((p) => [p.key, p.value])),
          cwd: resolve(base ?? homedir(), expandHome(config.cwd ?? ".")),
          roots: base === null ? [] : [pathToFileURL(base).href],
        }
      : {
          kind: "http",
          url: config.url,
          headers: Object.fromEntries(
            config.headers.map((p) => [p.key, p.value]),
          ),
          oauth: oauthServerOf(server),
        };
  const key = [config.kind, server.name, owner?.conversation ?? null, connect];
  return {
    id: createHash("sha256")
      .update(JSON.stringify([...key, config.timeoutSeconds]))
      .digest("hex")
      .slice(0, 16),
    server: server.name,
    conversation: owner?.conversation ?? null,
    connect,
    timeoutMs:
      config.timeoutSeconds === null ? undefined : config.timeoutSeconds * 1000,
    description: config.description?.trim() || undefined,
  };
}

/** How `server` signs in with OAuth, from its saved configuration; undefined: it doesn't. */
export function oauthServerOf(server: ServerRow): OAuthServer | undefined {
  const { config } = server;
  if (config.kind !== "http" || !signsIn(config)) return undefined;
  const entry = entryOf(config);
  return {
    name: server.name,
    url: config.url,
    config: "oauth" in entry ? entry.oauth : undefined,
  };
}

/** `~` and `~/…` as the home folder. */
function expandHome(value: string): string {
  return value === "~"
    ? homedir()
    : value.startsWith("~/")
      ? resolve(homedir(), value.slice(2))
      : value;
}
