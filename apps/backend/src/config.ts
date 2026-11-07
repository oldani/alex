import { mkdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type Config = {
  home: string;
  host: string;
  port: number;
  allowedHosts: string[];
  webDist: string;
};

/** Loopback host names, in the bracketed form `new URL().hostname` uses for IPv6. */
export const LOOPBACK_HOSTS = ["localhost", "127.0.0.1", "[::1]"] as const;

/** Whether a listen address (`HOST`, where IPv6 is unbracketed) is loopback-only. */
export function isLoopback(host: string) {
  return (LOOPBACK_HOSTS as readonly string[]).includes(bracketIPv6(host));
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
  const host = env.HOST ?? "127.0.0.1";
  hostname(bracketIPv6(host)); // Validate only; listen() takes the unbracketed form.
  const allowedHosts =
    env.ALEX_ALLOWED_HOSTS?.split(",").map((s) => hostname(s.trim())) ?? [];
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
  };
}

export async function prepareHome(
  home: string,
  warn: (message: string) => void,
) {
  await mkdir(home, { recursive: true, mode: 0o700 });
  const info = await stat(home);
  if (!info.isDirectory()) throw new Error("ALEX_HOME must be a directory");
  if (info.mode & 0o044) {
    warn(`ALEX_HOME is group- or world-readable; use chmod 700 ${home}`);
  }
}
