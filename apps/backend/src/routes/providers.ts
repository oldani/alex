import type { FastifyInstance } from "fastify";
import { compile, obj, str, type Static } from "@earendil-works/pi-schema";
import type { Equals } from "@alex/protocol";
import { HttpError } from "../http/errors.js";
const keyBody = obj({ key: str({ maxLength: 16384 }) });
true satisfies Equals<Static<typeof keyBody>, { key: string }>;
const keyValidator = compile(keyBody);
const params = compile(obj({ id: str({ minLength: 1, maxLength: 200 }) }));
export function providerRoutes(app: FastifyInstance) {
  app.get("/api/providers", async () => app.providers.statuses());
  app.get("/api/models", async () => app.providers.available());
  app.put("/api/providers/:id/api-key", async (request) => {
    if (!params.check(request.params) || !keyValidator.check(request.body))
      throw new HttpError(400, "bad_request", "Enter an API key");
    const { id } = request.params;
    const key = request.body.key.trim();
    if (!key) throw new HttpError(400, "bad_request", "Enter an API key");
    const result = await app.providers.saveApiKey(id, key);
    if (result === "invalid")
      throw new HttpError(
        422,
        "invalid_key",
        "The provider rejected this API key. Check the key and try again.",
      );
    if (result === "unreachable")
      throw new HttpError(
        502,
        "provider_unreachable",
        "Unable to reach the provider. Try again.",
      );
    return app.providers.status(id);
  });
  app.delete("/api/providers/:id/credential", async (request, reply) => {
    if (!params.check(request.params))
      throw new HttpError(400, "bad_request", "Invalid provider");
    await app.providers.logout(request.params.id);
    return reply.code(204).send();
  });
}
