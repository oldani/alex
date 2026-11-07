import type { FastifyInstance } from "fastify";
import { compile, obj, str, type Static } from "@earendil-works/pi-schema";
import type { Equals } from "@alex/protocol";
import { HttpError } from "../http/errors.js";
const answerBody = obj({ promptId: str(), value: str({ maxLength: 16384 }) });
true satisfies Equals<
  Static<typeof answerBody>,
  { promptId: string; value: string }
>;
const answer = compile(answerBody);
const providerParams = compile(obj({ id: str() }));
const loginParams = compile(obj({ loginId: str() }));
export function loginRoutes(app: FastifyInstance) {
  app.post("/api/providers/:id/login", async (request) => {
    if (!providerParams.check(request.params))
      throw new HttpError(400, "bad_request", "Invalid provider");
    return { loginId: await app.logins.start(request.params.id) };
  });
  app.post("/api/logins/:loginId/answer", async (request, reply) => {
    if (!loginParams.check(request.params) || !answer.check(request.body))
      throw new HttpError(400, "bad_request", "Invalid login answer");
    app.logins.answer(
      request.params.loginId,
      request.body.promptId,
      request.body.value,
    );
    return reply.code(204).send();
  });
  app.delete("/api/logins/:loginId", async (request, reply) => {
    if (!loginParams.check(request.params))
      throw new HttpError(400, "bad_request", "Invalid login");
    app.logins.cancel(request.params.loginId);
    return reply.code(204).send();
  });
}
