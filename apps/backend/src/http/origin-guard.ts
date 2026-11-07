import type { FastifyInstance } from "fastify";
import { HttpError } from "./errors.js";
export function originGuard(app: FastifyInstance, hosts: readonly string[]) {
  const allowed = new Set([
    "localhost",
    "127.0.0.1",
    "[::1]",
    ...hosts.map((h) => h.toLowerCase()),
  ]);
  const logged = new Map<string, number>();
  function reject(code: "forbidden_host" | "forbidden_origin", name: string) {
    const now = Date.now();
    if (now - (logged.get(name) ?? 0) > 60_000) {
      // Bound memory even when random Host values are sent.
      for (const [key, time] of logged)
        if (now - time > 60_000) logged.delete(key);
      if (logged.size < 1000) logged.set(name, now);
      app.log.warn(
        { code, hostname: name },
        "Rejected request; check ALEX_ALLOWED_HOSTS",
      );
    }
    throw new HttpError(
      403,
      code,
      code === "forbidden_host"
        ? "Host is not allowed"
        : "Origin is required and must be allowed",
    );
  }
  app.addHook("onRequest", async (request) => {
    let host: string;
    try {
      const raw = request.headers.host;
      if (!raw || /[\s/@?#\\]/.test(raw)) throw new Error();
      host = new URL("http://" + raw).hostname.toLowerCase();
    } catch {
      return reject("forbidden_host", "(invalid)");
    }
    if (!allowed.has(host)) return reject("forbidden_host", host);
    if (
      request.headers.upgrade?.toLowerCase() === "websocket" ||
      !["GET", "HEAD", "OPTIONS"].includes(request.method)
    ) {
      let origin: string;
      try {
        const url = new URL(request.headers.origin ?? "");
        if (
          !["http:", "https:"].includes(url.protocol) ||
          url.username ||
          url.password ||
          url.pathname !== "/" ||
          url.search ||
          url.hash
        )
          throw new Error();
        origin = url.hostname.toLowerCase();
      } catch {
        return reject("forbidden_origin", "(invalid origin)");
      }
      if (!allowed.has(origin)) return reject("forbidden_origin", origin);
    }
  });
}
