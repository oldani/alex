// Adapted from pi/apps/p2/plugins/mcp/config.ts (MIT).
// The owner's MCP configuration as pure functions: rows are checked with pi-mcp's `validateMcpServerConfig` (the
// shared `mcpServers` shape) on every write, secrets are redacted for the owner's view and kept across edits, and
// an `mcpServers` block pasted from another client is turned into rows.
import {
  type McpServerConfig,
  mcpNamespace,
  validateMcpServerConfig,
} from "@earendil-works/pi-mcp";
import { invalid } from "@alex/app/v1";
import {
  SERVER_NAME,
  type PairInput,
  type ServerConfig,
  type ServerConfigInput,
  type ServerView,
} from "./contract.ts";

const NAME = new RegExp(SERVER_NAME);

/** A configured server, as stored. */
export type ServerRow = {
  readonly name: string;
  readonly enabled: boolean;
  readonly config: ServerConfig;
};

/** The `mcpServers` entry of `config`, the shape pi-mcp checks. */
export function entryOf(config: ServerConfig): McpServerConfig {
  const base = {
    ...(config.description === null ? {} : { description: config.description }),
    ...(config.timeoutSeconds === null
      ? {}
      : { timeout: config.timeoutSeconds }),
  };
  if (config.kind === "stdio")
    return {
      ...base,
      command: config.command,
      args: config.args,
      env: Object.fromEntries(config.env.map((p) => [p.key, p.value])),
      ...(config.cwd === null ? {} : { cwd: config.cwd }),
    };
  const { oauth } = config;
  return {
    ...base,
    url: config.url,
    headers: Object.fromEntries(config.headers.map((p) => [p.key, p.value])),
    ...(oauth === null
      ? {}
      : {
          oauth: {
            ...(oauth.clientId === null ? {} : { clientId: oauth.clientId }),
            ...(oauth.scope === null ? {} : { scope: oauth.scope }),
            ...(oauth.callbackPort === null
              ? {}
              : { callbackPort: oauth.callbackPort }),
          },
        }),
  };
}

/** Why `config` can't be server `name`'s among `others` (the other servers' names), or undefined. */
export function problemOf(
  name: string,
  config: ServerConfig,
  others: readonly string[],
): string | undefined {
  if (!NAME.test(name))
    return `"${name}" isn't a valid name: use up to 32 letters, digits, "_" and "-"`;
  const taken = others.find(
    (other) => mcpNamespace(other) === mcpNamespace(name),
  );
  if (taken !== undefined)
    return taken === name
      ? `A server named "${name}" already exists`
      : `"${name}" would name its tools like those of "${taken}"`;
  const keys = config.kind === "stdio" ? config.env : config.headers;
  const seen = new Set<string>();
  for (const { key } of keys) {
    if (seen.has(key)) return `"${key}" is given twice`;
    seen.add(key);
  }
  const result = validateMcpServerConfig(name, entryOf(config));
  return result.kind === "invalid" ? result.error : undefined;
}

/** `input` with each kept secret (`value: null`) taken from `stored`; an unknown one is invalid. */
export function withSecrets(
  input: ServerConfigInput,
  stored: ServerConfig | undefined,
): ServerConfig {
  const fill = (
    pairs: readonly PairInput[],
    previous: readonly { key: string; value: string }[],
  ) =>
    pairs.map(({ key, value }) => {
      if (value !== null) return { key, value };
      const kept = previous.find((p) => p.key === key);
      if (kept === undefined)
        throw invalid("args", `Enter a value for "${key}"`);
      return kept;
    });
  if (input.kind === "stdio") {
    const { env, ...rest } = input;
    return {
      ...rest,
      env: fill(env, stored?.kind === "stdio" ? stored.env : []),
    };
  }
  const { headers, ...rest } = input;
  // A stored header goes only to the origin it was entered for.
  const sameOrigin =
    stored?.kind === "http" && originOf(stored.url) === originOf(input.url);
  for (const { key, value } of headers)
    if (value === null && stored?.kind === "http" && !sameOrigin)
      throw invalid(
        "args",
        `Enter "${key}" again: the URL now points to another server`,
      );
  return {
    ...rest,
    headers: fill(headers, stored?.kind === "http" ? stored.headers : []),
  };
}

function originOf(url: string): string | undefined {
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}

/** `row` as the owner sees it: secrets as their keys. */
export function redact(row: ServerRow): ServerView {
  const { config } = row;
  const keys = (pairs: readonly { key: string; value: string }[]) =>
    pairs.map(({ key, value }) => ({ key, set: value !== "" }));
  return {
    name: row.name,
    enabled: row.enabled,
    config:
      config.kind === "stdio"
        ? { ...config, env: keys(config.env) }
        : { ...config, headers: keys(config.headers) },
  };
}

/** The servers of a pasted `mcpServers` block (or its bare map), and why entries were skipped. */
export function parseImport(
  text: string,
  existing: readonly string[],
): {
  servers: ServerRow[];
  skipped: { name: string; reason: string }[];
} {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw invalid("args", "This isn't valid JSON");
  }
  if (!isRecord(value)) throw invalid("args", "Paste a JSON object");
  const entries = isRecord(value.mcpServers) ? value.mcpServers : value;
  const servers: ServerRow[] = [];
  const skipped: { name: string; reason: string }[] = [];
  const names = [...existing];
  for (const [name, raw] of Object.entries(entries)) {
    const parsed = rowOf(name, raw);
    if (typeof parsed === "string") {
      skipped.push({ name, reason: parsed });
      continue;
    }
    const reason = problemOf(name, parsed.config, names);
    if (reason !== undefined) {
      skipped.push({ name, reason });
      continue;
    }
    names.push(name);
    servers.push(parsed);
  }
  if (servers.length === 0 && skipped.length === 0)
    throw invalid("args", 'No servers found: paste an "mcpServers" object');
  return { servers, skipped };
}

/** One pasted entry as a row, or why it can't be one. */
function rowOf(name: string, raw: unknown): ServerRow | string {
  const result = validateMcpServerConfig(name, raw);
  if (result.kind === "invalid") return result.error;
  const entry = result.config;
  const { shared } = entry;
  if (shared !== undefined && typeof shared !== "boolean")
    return "shared must be true or false";
  const common = {
    description: entry.description?.trim() || null,
    timeoutSeconds:
      entry.timeout === undefined
        ? null
        : Math.min(3600, Math.ceil(entry.timeout)),
  };
  const pairs = (record: Record<string, string> | undefined) =>
    Object.entries(record ?? {}).map(([key, value]) => ({ key, value }));
  if (result.kind === "stdio")
    return {
      name,
      enabled: entry.enabled !== false,
      config: {
        kind: "stdio",
        command: result.config.command,
        args: result.config.args ?? [],
        env: pairs(result.config.env),
        cwd: result.config.cwd || null,
        shared: shared ?? false,
        ...common,
      },
    };
  const { oauth } = result.config;
  const unsupported = Object.keys(oauth ?? {}).find(
    (key) => !["clientId", "scope", "callbackPort"].includes(key),
  );
  if (unsupported !== undefined) return `oauth.${unsupported} isn't supported`;
  return {
    name,
    enabled: entry.enabled !== false,
    config: {
      kind: "http",
      url: result.config.url,
      headers: pairs(result.config.headers),
      oauth:
        oauth === undefined
          ? null
          : {
              clientId: oauth.clientId || null,
              scope: oauth.scope || null,
              callbackPort: oauth.callbackPort ?? null,
            },
      shared: shared ?? true,
      ...common,
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `value` with every `${NAME}` replaced by the server's environment variable; an unset one throws, naming it. */
export function expandVariables(value: string): string {
  return value.replace(
    /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g,
    (_match, name: string) => {
      const variable = process.env[name];
      if (variable === undefined)
        throw new Error(`environment variable ${name} is not set`);
      return variable;
    },
  );
}

/** Whether HTTP server `config` signs in with OAuth: no `Authorization` header configured, as in pi. */
export function signsIn(config: ServerConfig): boolean {
  return (
    config.kind === "http" &&
    !config.headers.some((h) => h.key.toLowerCase() === "authorization")
  );
}
