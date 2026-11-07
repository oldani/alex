import type { FastifyInstance } from "fastify";
import { bool, obj, str } from "@earendil-works/pi-schema";
export function healthRoutes(app: FastifyInstance) {
  app.get(
    "/api/health",
    { schema: { response: { 200: obj({ ok: bool(), version: str() }) } } },
    async () => ({ ok: true, version: "0.0.0" }),
  );
}
