import { mkdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type Config = {
  home: string;
  host: string;
  port: number;
  allowedHosts: string[];
  webDist?: string;
};
export function hostname(input: string): string {
  const url = new URL("http://" + input);
  if (
    url.hostname !== input.toLowerCase() ||
    url.port ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error(
      "Expected a host name without a scheme, path, or port: " + input,
    );
  const name = url.hostname.toLowerCase();
  if (
    !name.startsWith("[") &&
    (name.length > 253 ||
      !name
        .split(".")
        .every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))
  )
    throw new Error("Invalid host name: " + input);
  return name;
}
export function readConfig(env: NodeJS.ProcessEnv): Config {
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("PORT must be an integer between 1 and 65535");
  const host = env.HOST ?? "127.0.0.1";
  hostname(
    host.includes(":") && !host.startsWith("[") ? "[" + host + "]" : host,
  );
  const allowedHosts =
    env.ALEX_ALLOWED_HOSTS?.split(",").map((s) => hostname(s.trim())) ?? [];
  if (env.ALEX_HOME === "") throw new Error("ALEX_HOME must not be empty");
  if (env.ALEX_WEB_DIST === "")
    throw new Error("ALEX_WEB_DIST must not be empty");
  return {
    home: resolve(env.ALEX_HOME ?? resolve(homedir(), ".alex")),
    host,
    port,
    allowedHosts,
    webDist: resolve(
      env.ALEX_WEB_DIST ??
        fileURLToPath(new URL("../../web/dist", import.meta.url)),
    ),
  };
}
export async function prepareHome(
  home: string,
  warn: (message: string) => void,
) {
  await mkdir(home, { recursive: true, mode: 0o700 });
  const info = await stat(home);
  if (!info.isDirectory()) throw new Error("ALEX_HOME must be a directory");
  if (info.mode & 0o044)
    warn("ALEX_HOME is group- or world-readable; use chmod 700 " + home);
}
