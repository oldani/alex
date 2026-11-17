import { homedir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type Config = {
  home: string;
  host: string;
  port: number;
  allowedHosts: string[];
  webDist: string;
  publicUrl?: string;
  /** Where model catalogs come from; `null` keeps the cached and bundled catalogs. */
  modelCatalogUrl: string | null;
};

export const localOrigin = ({ host, port }: Pick<Config, "host" | "port">) =>
  `http://${host === "::1" ? "[::1]" : host}:${port}`;

/** Loopback host names, in the bracketed form `new URL().hostname` uses for IPv6. */
const LOOPBACK_HOSTS: readonly string[] = ["localhost", "127.0.0.1", "[::1]"];

/** Whether a listen address (`HOST`, where IPv6 is unbracketed) is loopback-only. */
function isLoopback(host: string) {
  return LOOPBACK_HOSTS.includes(bracketIPv6(host));
}

/**
 * `value` as the origin of an owner link: HTTPS, or HTTP on loopback, with nothing but scheme, host, and port;
 * `undefined` for anything else.
 */
export function linkOrigin(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  const valid =
    (url.protocol === "https:" ||
      (url.protocol === "http:" && LOOPBACK_HOSTS.includes(url.hostname))) &&
    !url.username &&
    !url.password &&
    url.pathname === "/" &&
    !url.search &&
    !url.hash;
  return valid ? url.origin : undefined;
}

function bracketIPv6(host: string) {
  return host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
}

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Parses a bare host name (no scheme, port, or path), lowercased. */
export function hostname(input: string): string {
  const url = new URL(`http://${input}`);
  const bare =
    url.hostname === input.toLowerCase() &&
    !url.port &&
    !url.username &&
    !url.password &&
    url.pathname === "/" &&
    !url.search &&
    !url.hash;
  if (!bare) {
    throw new Error(
      `Expected a host name without a scheme, path, or port: ${input}`,
    );
  }
  const name = url.hostname;
  const valid =
    name.startsWith("[") ||
    (name.length <= 253 && name.split(".").every((label) => LABEL.test(label)));
  if (!valid) throw new Error(`Invalid host name: ${input}`);
  return name;
}

function nonEmpty(env: NodeJS.ProcessEnv, key: string) {
  const value = env[key];
  if (value === "") throw new Error(`${key} must not be empty`);
  return value;
}

export function readConfig(env: NodeJS.ProcessEnv): Config {
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535");
  }
  const host = env.HOST === "[::1]" ? "::1" : (env.HOST ?? "127.0.0.1");
  hostname(bracketIPv6(host));
  if (!isLoopback(host)) throw new Error("HOST must be a loopback address");
  const allowedHosts =
    env.ALEX_ALLOWED_HOSTS?.split(",").map((s) => {
      const value = s.trim();
      const url = new URL(`https://${value}`);
      hostname(url.hostname);
      if (
        (url.host !== value && value !== `${url.hostname}:443`) ||
        url.pathname !== "/" ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      )
        throw new Error("Invalid allowed host");
      return value;
    }) ?? [];
  const publicUrl = nonEmpty(env, "ALEX_PUBLIC_URL");
  if (publicUrl) {
    const url = new URL(publicUrl);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    )
      throw new Error("ALEX_PUBLIC_URL must be an HTTPS origin");
    if (!allowedHosts.includes(url.host)) allowedHosts.push(url.host);
  }
  const catalog = nonEmpty(env, "ALEX_MODEL_CATALOG_URL") ?? "https://pi.dev";
  let modelCatalogUrl: string | null = null;
  if (catalog !== "off") {
    const url = new URL(catalog);
    if (url.protocol !== "https:" && url.protocol !== "http:")
      throw new Error("ALEX_MODEL_CATALOG_URL must be an HTTP(S) URL or off");
    modelCatalogUrl = url.origin;
  }
  const home = nonEmpty(env, "ALEX_HOME") ?? resolve(homedir(), ".alex");
  const webDist =
    nonEmpty(env, "ALEX_WEB_DIST") ??
    fileURLToPath(new URL("../../web/dist", import.meta.url));
  return {
    home: resolve(home),
    host,
    port,
    allowedHosts,
    webDist: resolve(webDist),
    modelCatalogUrl,
    ...(publicUrl ? { publicUrl: new URL(publicUrl).origin } : {}),
  };
}
