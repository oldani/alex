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
    // These browser entry points must not be downloaded as attachments: sent as text with their type.
    if (path === "sw.js" || path === "manifest.webmanifest")
      return {
        kind: "html",
        body: await text(path),
        headers: { "Content-Type": mimeOf(path), "Cache-Control": cache },
      };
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
    "GET /sw.js": {
      public: true,
      handler: async () => file("sw.js", "no-cache"),
    },
    "GET /registerSW.js": {
      public: true,
      handler: async () => file("registerSW.js", "no-cache"),
    },
    "GET /manifest.webmanifest": {
      public: true,
      handler: async () => file("manifest.webmanifest", "no-cache"),
    },
    "GET /*": {
      public: true,
      page: true,
      handler: async (r, ctx) => {
        // Decoded by Chord, which answers a malformed escape 400 before any route runs.
        const path = r.params["*"] ?? "";
        if (/^workbox-[^/]+\.js$/.test(path)) return file(path, "no-cache");
        if (/^icon-[^/]+\.png$/.test(path))
          return file(path, "public, max-age=86400");
        // Panel routes may end in a filename with an extension.
        const panel = /^c\/[^/]+\/(?:files|changes|commits)(?:\/.*)?$/.test(
          path,
        );
        if (!panel && (extname(path) || !/^(?:|new|c\/[^/]+)$/.test(path)))
          return { kind: "error", status: 404 };
        return page(r, ctx.principal);
      },
    },
  };
}
