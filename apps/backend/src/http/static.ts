import { stat } from "node:fs/promises";
import { extname, relative, sep } from "node:path";
import type { FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";

const IMMUTABLE = "public, max-age=31536000, immutable";
const API = /^\/api(?:[/?]|$)/;

export async function serveWeb(app: FastifyInstance, webDist?: string) {
  const exists =
    webDist !== undefined &&
    (await stat(webDist).then(
      (s) => s.isDirectory(),
      () => false,
    ));
  if (exists) {
    await app.register(fastifyStatic, {
      root: webDist,
      wildcard: false,
      // Vite writes content-hashed files to assets/; everything else may change between builds.
      setHeaders(reply, path) {
        const hashed = relative(webDist, path).startsWith(`assets${sep}`);
        reply.header("Cache-Control", hashed ? IMMUTABLE : "no-cache");
      },
    });
  } else app.log.warn("Web app not built; run npm run build");
  app.setNotFoundHandler((request, reply) => {
    const path = request.url.split("?")[0] ?? "";
    // Client routes get the app. A missing file (say, an old hashed asset) is a real 404, never HTML.
    const clientRoute =
      exists &&
      request.method === "GET" &&
      !API.test(request.url) &&
      extname(path) === "";
    if (clientRoute)
      return reply.header("Cache-Control", "no-cache").sendFile("index.html");
    return reply
      .code(404)
      .send({ error: { code: "not_found", message: "Not found" } });
  });
}
