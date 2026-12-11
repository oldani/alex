// MCP servers' contracts: the server's data object (`McpData`: the owner's configuration in a table, every MCP process
// and connection, the leases of conversation workers, OAuth sign-ins) and its view per principal (`Mcp`: a
// conversation worker leases its folder and calls tools; the owner configures servers, sees and restarts their
// instances, and signs in and out of HTTP servers). Secrets (environment and header values, tokens) never leave the
// server: the owner's view has their keys only.
import {
  arr,
  bool,
  int,
  lit,
  local,
  method,
  nullable,
  obj,
  oneOf,
  opt,
  remote,
  serverHost,
  str,
  union,
  unknown,
  type Schema,
  type Static,
  type ConversationId,
} from "@alex/app/v1";
import { unsafe } from "@earendil-works/pi-schema";
import type { CallToolResult } from "@earendil-works/pi-mcp";

/** A JSON value, as Chord states hold them. */
export type Json =
  | string
  | number
  | boolean
  | null
  | Json[]
  | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

/** Server names: what tool names and code mode namespaces are made of. */
export const SERVER_NAME = "^[A-Za-z0-9_-]{1,32}$";
const name = str({ pattern: SERVER_NAME });

/** An environment variable or a header, as stored. */
const Pair = obj({ key: str({ min: 1 }), value: str() });
/** OAuth client settings of an HTTP server, for authorization servers without dynamic client registration. */
const OAuthSettings = obj({
  clientId: nullable(str({ min: 1 })),
  scope: nullable(str({ min: 1 })),
  callbackPort: nullable(int({ min: 1, max: 65535 })),
});
const common = {
  /** One process or connection for every conversation; otherwise one per conversation. */
  shared: bool(),
  /** Per-request timeout; null: pi-mcp's default. */
  timeoutSeconds: nullable(int({ min: 1, max: 3600 })),
  /** What the server offers, in a sentence: the model reads it beside the server's tools. */
  description: nullable(str()),
};
/** A server's configuration as stored (`servers.config`, v1). */
export const ServerConfig = union([
  obj({
    kind: lit("stdio"),
    command: str({ min: 1 }),
    args: arr(str()),
    env: arr(Pair),
    /** Relative to the conversation's folder (a shared server's: the home folder); null: that folder. */
    cwd: nullable(str({ min: 1 })),
    ...common,
  }),
  obj({
    kind: lit("http"),
    url: str({ min: 1 }),
    headers: arr(Pair),
    oauth: nullable(OAuthSettings),
    ...common,
  }),
]);
export type ServerConfig = Static<typeof ServerConfig>;

/** A pair as the owner sees it: its key, and whether it has a value. */
const PairView = obj({ key: str(), set: bool() });
/** A pair as the owner sends it: a new value, or null to keep the stored one (the key's, before a rename of it). */
const PairInput = obj({ key: str({ min: 1 }), value: nullable(str()) });
export type PairInput = Static<typeof PairInput>;
function configWith<P>(pair: Schema<P>) {
  return union([
    obj({
      kind: lit("stdio"),
      command: str({ min: 1 }),
      args: arr(str()),
      env: arr(pair),
      cwd: nullable(str({ min: 1 })),
      ...common,
    }),
    obj({
      kind: lit("http"),
      url: str({ min: 1 }),
      headers: arr(pair),
      oauth: nullable(OAuthSettings),
      ...common,
    }),
  ]);
}
/** A configuration as the owner sees it: secrets as keys. */
export const ServerConfigView = configWith(PairView);
/** A configuration as the owner sends it. */
export const ServerConfigInput = configWith(PairInput);
export type ServerConfigInput = Static<typeof ServerConfigInput>;

/** A configured server as the owner sees it. */
export const ServerView = obj({
  name: str(),
  enabled: bool(),
  config: ServerConfigView,
});
export type ServerView = Static<typeof ServerView>;

/** An MCP tool as its server lists it (`tools/list`). */
const ToolSchema = obj({
  name: str(),
  title: opt(str()),
  description: opt(str()),
  inputSchema: unsafe<JsonObject>(unknown()),
  outputSchema: opt(unsafe<JsonObject>(unknown())),
  annotations: opt(unsafe<JsonObject>(unknown())),
});
export type McpTool = Static<typeof ToolSchema>;

/** One running (or failed) server process or connection. */
export const InstanceSchema = obj({
  id: str(),
  server: str(),
  /** The conversation it serves; null: shared by every conversation. */
  conversation: nullable(str()),
  /** An HTTP server that signs in with OAuth (no `Authorization` header configured). */
  oauth: bool(),
  /** `sign-in`: the HTTP server asked for authorization. */
  status: oneOf(["starting", "connected", "sign-in", "failed"]),
  error: opt(str()),
  /** Kept while it reconnects. */
  tools: arr(ToolSchema),
  /** The server's instructions from `initialize`, if it sent any. */
  instructions: opt(str()),
  /** The configured description, if any. */
  description: opt(str()),
});
export type Instance = Static<typeof InstanceSchema>;

/** A sign-in under way (`waiting` for the browser's redirect back or a pasted URL) or failed, one per server. */
export const SignInSchema = obj({
  id: str(),
  server: str(),
  via: oneOf(["loopback", "route"]),
  status: oneOf(["waiting", "failed"]),
  error: opt(str()),
});
export type SignIn = Static<typeof SignInSchema>;

/** A begun sign-in: signed in at once (stored tokens refreshed), or the authorization URL to open. */
const SignInStart = union([
  obj({ kind: lit("authorized") }),
  obj({ kind: lit("redirect"), url: str() }),
]);

/** What `importJson` did: the servers added, and why the others were skipped. */
const ImportResult = obj({
  added: arr(str()),
  skipped: arr(obj({ name: str(), reason: str() })),
});

/** `tools/call`'s result as the server sent it. */
const CallResult = unsafe<CallToolResult>({ type: "object" });
/** Tool arguments: any JSON object; the MCP server checks them. */
const Args = unsafe<Record<string, Json>>({
  type: "object",
  patternProperties: { "^.*$": unknown() },
});
/** The most servers the owner configures. */
export const MAX_SERVERS = 100;
/** The largest `mcpServers` text the owner imports. */
export const IMPORT_MAX_CHARS = 256 * 1024;

const Upsert = obj({
  /** The server's name before this edit; null: a new server. */
  previous: nullable(str()),
  name,
  enabled: bool(),
  config: ServerConfigInput,
});
const SignInArgs = obj({
  server: str(),
  /** The page's origin: a loopback one returns to a loopback callback, any other to its `/mcp/callback`. */
  origin: str(),
});
const Paste = obj({ id: str(), redirectUrl: str({ max: 8192 }) });
const Caller = {
  conversation: str<ConversationId>(),
  generation: int(),
  incarnation: str(),
};

/** The server's MCP data: host-internal, reached through `Mcp`. */
export const McpData = local("alex.mcp-data", {
  version: 2,
  params: {},
  members: {
    servers: arr(ServerView),
    instances: arr(InstanceSchema),
    signIns: arr(SignInSchema),
    /** Which instances each conversation's lease uses. */
    leases: arr(
      obj({ conversation: str<ConversationId>(), instances: arr(str()) }),
    ),
    upsert: method(Upsert),
    remove: method(obj({ name: str() })),
    setEnabled: method(obj({ name: str(), enabled: bool() })),
    importJson: method(
      obj({ text: str({ max: IMPORT_MAX_CHARS }) }),
      ImportResult,
    ),
    restart: method(obj({ name: str() })),
    /** Leases the configured servers for the caller's conversation in `cwd`; a newer generation refuses an older one. */
    lease: method(obj({ ...Caller, cwd: str({ min: 1 }) })),
    /** Ends the conversation's lease (its view ended). */
    releaseLease: method(obj({ conversation: str<ConversationId>() })),
    call: method(
      obj({
        ...Caller,
        server: str(),
        instance: str(),
        tool: str(),
        args: Args,
      }),
      CallResult,
    ),
    signIn: method(SignInArgs, SignInStart),
    paste: method(Paste),
    cancelSignIn: method(obj({ id: str() })),
    signOut: method(obj({ name: str() })),
    /** Completes the route sign-in whose `state` the callback route's authorization response carries. */
    completeSignIn: method(
      obj({
        state: str(),
        code: opt(str()),
        iss: opt(str()),
        error: opt(str()),
      }),
      obj({ server: str() }),
    ),
  },
});

/** What each tick gives `Mcp`. */
export const MCP_WORKER = ["leased", "lease", "call"] as const;
export const MCP_OWNER = [
  "servers",
  "instances",
  "signIns",
  "upsert",
  "remove",
  "setEnabled",
  "importJson",
  "restart",
  "signIn",
  "paste",
  "cancelSignIn",
  "signOut",
] as const;
/**
 * MCP servers as a principal sees them: a conversation worker leases its folder and calls tools (its conversation and
 * generation from its principal, its incarnation from the link); the owner configures servers, sees their instances,
 * restarts them and signs in and out. Nobody else gets one.
 */
export const Mcp = remote("alex.mcp", {
  // 2: a call names the instance whose tool it is.
  // 3: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 3,
  params: {},
  hostAddress: serverHost,
  state: {
    /** The instances the conversation's lease uses (worker). */
    leased: arr(InstanceSchema),
    servers: arr(ServerView),
    instances: arr(InstanceSchema),
    signIns: arr(SignInSchema),
  },
  methods: {
    lease: method(obj({ cwd: str({ min: 1 }) })),
    /** A tool of `instance`, the one that listed it: a replaced instance refuses. */
    call: method(
      obj({ server: str(), instance: str(), tool: str(), args: Args }),
      CallResult,
    ),
    upsert: method(Upsert),
    remove: method(obj({ name: str() })),
    setEnabled: method(obj({ name: str(), enabled: bool() })),
    importJson: method(
      obj({ text: str({ max: IMPORT_MAX_CHARS }) }),
      ImportResult,
    ),
    /** Connects every instance of the server again now. */
    restart: method(obj({ name: str() })),
    signIn: method(SignInArgs, SignInStart),
    /** Completes sign-in `id` with the final redirect URL the owner copied from the browser's address bar. */
    paste: method(Paste),
    cancelSignIn: method(obj({ id: str() })),
    /** Forgets the server's OAuth tokens; its instances reconnect without them. */
    signOut: method(obj({ name: str() })),
  },
  ticks: {
    worker: { gives: MCP_WORKER },
    owner: { gives: MCP_OWNER },
  },
});
