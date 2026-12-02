import type { ServerConfigInput, ServerView } from "@plugins/mcp/contract";

/** An environment variable or header in the form: `stored` keys have a value on the server the page never sees. */
export type PairDraft = { key: string; value: string; stored: boolean };

/** The MCP server form's fields, as typed. */
export type ServerDraft = {
  name: string;
  enabled: boolean;
  kind: "stdio" | "http";
  command: string;
  /** One argument per line. */
  args: string;
  cwd: string;
  env: PairDraft[];
  url: string;
  headers: PairDraft[];
  clientId: string;
  scope: string;
  callbackPort: string;
  shared: boolean;
  timeout: string;
  description: string;
};

/** The form for `server`, or a new server's. */
export function draftOf(server: ServerView | undefined): ServerDraft {
  const pairs = (list: readonly { key: string; set: boolean }[]) =>
    list.map(({ key, set }) => ({ key, value: "", stored: set }));
  const draft: ServerDraft = {
    name: server?.name ?? "",
    enabled: server?.enabled ?? true,
    kind: server?.config.kind ?? "stdio",
    command: "",
    args: "",
    cwd: "",
    env: [],
    url: "",
    headers: [],
    clientId: "",
    scope: "",
    callbackPort: "",
    shared: false,
    timeout: "",
    description: "",
  };
  if (!server) return draft;
  const { config } = server;
  const common = {
    shared: config.shared,
    timeout:
      config.timeoutSeconds === null ? "" : String(config.timeoutSeconds),
    description: config.description ?? "",
  };
  return config.kind === "stdio"
    ? {
        ...draft,
        ...common,
        command: config.command,
        args: config.args.join("\n"),
        cwd: config.cwd ?? "",
        env: pairs(config.env),
      }
    : {
        ...draft,
        ...common,
        url: config.url,
        headers: pairs(config.headers),
        clientId: config.oauth?.clientId ?? "",
        scope: config.oauth?.scope ?? "",
        callbackPort:
          config.oauth?.callbackPort == null
            ? ""
            : String(config.oauth.callbackPort),
      };
}

/**
 * What the form sends: a stored value left empty is kept on the server (`null`), so editing a server never needs its
 * secrets. Rows without a key are dropped.
 */
export function inputOf(draft: ServerDraft): ServerConfigInput {
  const pairs = (list: readonly PairDraft[]) =>
    list
      .filter((p) => p.key.trim())
      .map((p) => ({
        key: p.key.trim(),
        value: p.stored && p.value === "" ? null : p.value,
      }));
  const text = (value: string) => value.trim() || null;
  const number = (value: string) =>
    value.trim() === "" ? null : Number(value.trim());
  const common = {
    shared: draft.shared,
    timeoutSeconds: number(draft.timeout),
    description: text(draft.description),
  };
  if (draft.kind === "stdio")
    return {
      kind: "stdio",
      command: draft.command.trim(),
      args: draft.args
        .split("\n")
        .map((arg) => arg.trim())
        .filter(Boolean),
      env: pairs(draft.env),
      cwd: text(draft.cwd),
      ...common,
    };
  const oauth = {
    clientId: text(draft.clientId),
    scope: text(draft.scope),
    callbackPort: number(draft.callbackPort),
  };
  return {
    kind: "http",
    url: draft.url.trim(),
    headers: pairs(draft.headers),
    oauth: Object.values(oauth).some((v) => v !== null) ? oauth : null,
    ...common,
  };
}
