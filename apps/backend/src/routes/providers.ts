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
  app.put("/api/providers/:id/api-key", async (request) => {
    if (!params.check(request.params) || !keyValidator.check(request.body))
      throw new HttpError(400, "bad_request", "Enter an API key");
    const { id } = request.params;
    const provider = app.providers.provider(id);
    if (!provider.auth.apiKey)
      throw new HttpError(
        400,
        "bad_request",
        "This provider does not support API keys",
      );
    const key = request.body.key.trim();
    if (!key) throw new HttpError(400, "bad_request", "Enter an API key");
    const model = [...provider.getModels()].sort(
      (a, b) => a.cost.input - b.cost.input,
    )[0];
    if (!model)
      throw new HttpError(
        502,
        "provider_unreachable",
        "No model is available to validate this key",
      );
    let status: number | undefined;
    try {
      const result = await app.providers.models.completeSimple(
        model,
        { messages: [{ role: "user", content: "hi", timestamp: Date.now() }] },
        {
          apiKey: key,
          maxTokens: 1,
          maxRetries: 0,
          // SDK failures can happen before onResponse; capture rejected HTTP responses too.
          fetch: async (input, init) => {
            const response = await fetch(input, init);
            status = response.status;
            return response;
          },
          signal: AbortSignal.timeout(15_000),
          onResponse: (response) => {
            status = response.status;
          },
        },
      );
      if (status === 401 || status === 403)
        throw new HttpError(
          422,
          "invalid_key",
          "The provider rejected this API key. Check the key and try again.",
        );
      if (
        result.stopReason === "error" ||
        result.stopReason === "aborted" ||
        (status !== undefined && status >= 400)
      )
        throw new HttpError(
          502,
          "provider_unreachable",
          "Unable to validate the key. Check your connection and try again.",
        );
    } catch (error) {
      if (error instanceof HttpError) throw error;
      if (status === 401 || status === 403)
        throw new HttpError(
          422,
          "invalid_key",
          "The provider rejected this API key. Check the key and try again.",
        );
      throw new HttpError(
        502,
        "provider_unreachable",
        "Unable to reach the provider. Try again.",
      );
    }
    await app.providers.credentials.modify(id, async () => ({
      type: "api_key",
      key,
    }));
    return app.providers.status(id);
  });
  app.delete("/api/providers/:id/credential", async (request, reply) => {
    if (!params.check(request.params))
      throw new HttpError(400, "bad_request", "Invalid provider");
    const { id } = request.params;
    app.providers.provider(id);
    await app.providers.models.logout(id);
    return reply.code(204).send();
  });
}
