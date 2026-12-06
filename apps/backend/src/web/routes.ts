import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import {
  fileResponse,
  type HttpContribution,
  type HttpRequest,
  type HttpResponse,
} from "@earendil-works/chord/http";
import type { Ctx } from "@earendil-works/chord";
import type { OwnerAccess } from "#src/auth/owner-access.ts";
const MIME: Record<string, string> = {
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};
const mimeOf = (path: string) =>
  MIME[extname(path)] ?? "application/octet-stream";
export function webRoutes(
  dist: string,
  access: OwnerAccess,
  port: number,
): HttpContribution["routes"] {
  /** `path`'s text; a path outside `dist` (symbolic links included) is refused by `fileResponse` first. */
  async function text(path: string) {
    await fileResponse(join(dist, path), { root: dist, mime: mimeOf(path) });
    return readFile(join(dist, path), "utf8");
  }
  async function file(path: string, cache: string): Promise<HttpResponse> {
    const result = await fileResponse(join(dist, path), {
      root: dist,
      mime: mimeOf(path),
    });
    return { ...result, headers: { "Cache-Control": cache } };
  }
  async function page(
    r: HttpRequest,
    principal: Ctx["principal"],
  ): Promise<HttpResponse> {
    // Chord 1.5.2 has no page-401 handler. The public page gate only redirects; all data contracts remain private.
    // Do not re-authenticate a cookie Chord deliberately ignored (e.g. a foreign iframe).
    const session =
      principal?.kind === "owner" ? access.session(r, port) : undefined;
    if (!session || principal?.device !== session.id)
      return { kind: "redirect", to: "/signin" };
    const html = await text("index.html");
    const cookie = access.renew(session, port, r.provenance.kind === "remote");
    return {
      kind: "html",
      body: html.replace(/<script\b/g, `<script nonce="${r.nonce}"`),
      headers: {
        "Cache-Control": "no-cache",
        ...(cookie ? { "Set-Cookie": cookie } : {}),
      },
    };
  }
  return {
    "GET /assets/*": async (r) =>
      file(
        `assets/${r.params["*"] ?? ""}`,
        "private, max-age=31536000, immutable",
      ),
    "GET /favicon.ico": {
      public: true,
      handler: async () => file("favicon.ico", "public, max-age=86400"),
    },
    // Public: browsers fetch the manifest and its icons without cookies when installing the app.
    "GET /manifest.webmanifest": {
      public: true,
      handler: async () => file("manifest.webmanifest", "no-cache"),
    },
    "GET /icons/*": {
      public: true,
      handler: async (r) =>
        file(`icons/${r.params["*"] ?? ""}`, "public, max-age=86400"),
    },
    "GET /*": {
      public: true,
      page: true,
      handler: async (r, ctx) => {
        // Decoded by Chord, which answers a malformed escape 400 before any route runs.
        const path = r.params["*"] ?? "";
        if (extname(path) || !/^(?:|new|c\/[^/]+)$/.test(path))
          return { kind: "error", status: 404 };
        return page(r, ctx.principal);
      },
    },
  };
}
