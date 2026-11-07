import type { FastifyInstance } from "fastify";
import { LOOPBACK_HOSTS } from "../config.js";
import { HttpError } from "./errors.js";

const LOG_INTERVAL_MS = 60_000;
const MAX_LOGGED_NAMES = 1000;
const SAFE_METHODS = ["GET", "HEAD", "OPTIONS"];

/** Logs once per name per interval; memory stays bounded even when random Host values are sent. */
function rejectionLog(log: (name: string) => void) {
  const lastLogged = new Map<string, number>();
  return (name: string) => {
    const now = Date.now();
    const last = lastLogged.get(name);
    if (last !== undefined && now - last < LOG_INTERVAL_MS) return;
    // Re-insert so iteration order is oldest first; evict from the front.
    lastLogged.delete(name);
    lastLogged.set(name, now);
    for (const [key, time] of lastLogged) {
      if (lastLogged.size <= MAX_LOGGED_NAMES && now - time < LOG_INTERVAL_MS)
        break;
      lastLogged.delete(key);
    }
    log(name);
  };
}

function parseHost(raw: string | undefined) {
  if (!raw || /[\s/@?#\\]/.test(raw)) return undefined;
  try {
    return new URL(`http://${raw}`).hostname;
  } catch {
    return undefined;
  }
}

function parseOrigin(raw: string | undefined) {
  try {
    const url = new URL(raw ?? "");
    const bare =
      (url.protocol === "http:" || url.protocol === "https:") &&
      !url.username &&
      !url.password &&
      url.pathname === "/" &&
      !url.search &&
      !url.hash;
    return bare ? url.hostname : undefined;
  } catch {
    return undefined;
  }
}

export function originGuard(app: FastifyInstance, hosts: readonly string[]) {
  const allowed = new Set<string>([
    ...LOOPBACK_HOSTS,
    ...hosts.map((h) => h.toLowerCase()),
  ]);
  const logRejection = rejectionLog((name) =>
    app.log.warn(
      { hostname: name },
      "Rejected request; check ALEX_ALLOWED_HOSTS",
    ),
  );
  function reject(code: "forbidden_host" | "forbidden_origin", name: string) {
    logRejection(name);
    return new HttpError(
      403,
      code,
      code === "forbidden_host"
        ? "Host is not allowed"
        : "Origin is required and must be allowed",
    );
  }

  app.addHook("onRequest", async (request) => {
    const host = parseHost(request.headers.host);
    if (host === undefined) throw reject("forbidden_host", "(invalid)");
    if (!allowed.has(host)) throw reject("forbidden_host", host);
    const needsOrigin =
      request.headers.upgrade?.toLowerCase() === "websocket" ||
      !SAFE_METHODS.includes(request.method);
    if (!needsOrigin) return;
    const origin = parseOrigin(request.headers.origin);
    if (origin === undefined)
      throw reject("forbidden_origin", "(invalid origin)");
    if (!allowed.has(origin)) throw reject("forbidden_origin", origin);
  });
}
