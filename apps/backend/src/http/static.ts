import { stat } from "node:fs/promises";
import { basename } from "node:path";
import type { FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
export async function serveWeb(app: FastifyInstance, webDist?: string) {
  const exists =
    webDist &&
    (await stat(webDist).then(
      (s) => s.isDirectory(),
      () => false,
    ));
  if (exists) {
    await app.register(fastifyStatic, {
      root: webDist,
      wildcard: false,
      setHeaders(response, path) {
        const name = basename(path);
        response.header(
          "Cache-Control",
          /-[\w-]{8,}\./.test(name)
            ? "public, max-age=31536000, immutable"
            : "no-cache",
        );
      },
    });
  } else app.log.warn("Web app not built; run npm run build");
  app.setNotFoundHandler((request, reply) => {
    if (
      exists &&
      request.method === "GET" &&
      request.url.split("?")[0] !== "/api" &&
      !request.url.startsWith("/api/")
    ) {
      return reply.header("Cache-Control", "no-cache").sendFile("index.html");
    }
    return reply
      .code(404)
      .send({ error: { code: "not_found", message: "Not found" } });
  });
}
