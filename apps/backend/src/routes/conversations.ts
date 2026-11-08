import type { FastifyInstance } from "fastify";
import {
  arr,
  bool,
  compile,
  lit,
  nullable,
  obj,
  oneOf,
  opt,
  str,
  union,
  type Static,
} from "@earendil-works/pi-schema";
import type {
  CreateConversationBody,
  SubmitBody,
  UpdateConversationBody,
  Equals,
} from "@alex/protocol";
import { thinkingSchema } from "../settings/settings.js";
import { HttpError } from "../http/errors.js";
const requestId = str({ minLength: 1, maxLength: 200 });
const model = obj({
  provider: str({ minLength: 1 }),
  modelId: str({ minLength: 1 }),
});
const content = union([
  str({ minLength: 1, pattern: "\\S" }),
  arr(
    union([
      obj({ type: lit("text"), text: str() }),
      obj({
        type: lit("image"),
        data: str({ minLength: 1 }),
        mimeType: str({ minLength: 1 }),
      }),
    ]),
    { minItems: 1 },
  ),
]);
const createSchema = obj({
  requestId,
  projectId: nullable(str({ minLength: 1 })),
  model,
  thinking: thinkingSchema,
  content,
});
const submitSchema = obj({
  requestId,
  content,
  mode: oneOf(["steer", "followUp"]),
});
const updateSchema = obj({
  title: opt(str({ minLength: 1, maxLength: 200, pattern: "\\S" })),
  settled: opt(bool()),
  model: opt(model),
  thinking: opt(thinkingSchema),
});
true satisfies Equals<Static<typeof createSchema>, CreateConversationBody>;
true satisfies Equals<Static<typeof submitSchema>, SubmitBody>;
true satisfies Equals<Static<typeof updateSchema>, UpdateConversationBody>;
const create = compile(createSchema),
  submit = compile(submitSchema),
  update = compile(updateSchema);
const params = compile(
  obj({
    id: str({ pattern: "^[1-9]\\d*$" }),
    submissionId: opt(str({ pattern: "^[1-9]\\d*$" })),
  }),
);
const resume = compile(obj({ requestId }));
const query = compile(
  obj({
    before: opt(str({ pattern: "^[1-9]\\d*$" })),
    after: opt(str({ pattern: "^\\d+$" })),
    limit: opt(str({ pattern: "^[1-9]\\d*$" })),
  }),
);
function ids(input: unknown) {
  if (!params.check(input))
    throw new HttpError(400, "bad_request", "Invalid conversation ID");
  return input;
}
export function conversationRoutes(app: FastifyInstance) {
  const service = app.conversations;
  app.get("/api/conversations", () => service.list());
  app.post("/api/conversations", async (request, reply) => {
    if (!create.check(request.body))
      throw new HttpError(400, "bad_request", "Invalid conversation");
    return reply.code(201).send(await service.create(request.body));
  });
  app.get("/api/conversations/:id", (request) =>
    service.meta(ids(request.params).id),
  );
  app.post("/api/conversations/:id/messages", (request) => {
    if (!submit.check(request.body))
      throw new HttpError(400, "bad_request", "Invalid message");
    return service.submit(ids(request.params).id, request.body);
  });
  app.delete(
    "/api/conversations/:id/inbox/:submissionId",
    async (request, reply) => {
      const { id, submissionId } = ids(request.params);
      if (!submissionId)
        throw new HttpError(400, "bad_request", "Missing queued message ID");
      await service.withdraw(id, submissionId);
      return reply.code(204).send();
    },
  );
  app.post("/api/conversations/:id/abort", async (request, reply) => {
    await service.abort(ids(request.params).id);
    return reply.code(204).send();
  });
  app.post("/api/conversations/:id/continue", (request) => {
    if (!resume.check(request.body))
      throw new HttpError(400, "bad_request", "Missing request ID");
    return service.continueRun(ids(request.params).id, request.body.requestId);
  });
  app.patch("/api/conversations/:id", (request) => {
    if (!update.check(request.body))
      throw new HttpError(400, "bad_request", "Invalid conversation update");
    return service.update(ids(request.params).id, request.body);
  });
  app.delete("/api/conversations/:id", async (request, reply) => {
    await service.delete(ids(request.params).id);
    return reply.code(204).send();
  });
  app.get("/api/conversations/:id/entries", (request) => {
    if (!query.check(request.query))
      throw new HttpError(400, "bad_request", "Invalid entry bounds");
    const { before, after, limit } = request.query;
    const count = limit === undefined ? 50 : Number(limit);
    if (!Number.isSafeInteger(count) || count > 200)
      throw new HttpError(
        400,
        "bad_request",
        "Limit must be between 1 and 200",
      );
    return service.entries(ids(request.params).id, {
      ...(before ? { before } : {}),
      ...(after ? { after } : {}),
      limit: count,
    });
  });
}
