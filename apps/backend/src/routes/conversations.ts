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
const idPattern = "^[1-9]\\d*$";
const params = compile(
  obj({
    id: str({ pattern: idPattern }),
    submissionId: opt(str({ pattern: idPattern })),
  }),
);
const resume = compile(obj({ requestId }));
const query = compile(
  obj({
    min: opt(str({ pattern: idPattern })),
    max: opt(str({ pattern: idPattern })),
    order: opt(oneOf(["ascending", "descending"])),
    limit: opt(str({ pattern: "^[1-9]\\d{0,2}$" })),
  }),
);
const MAX_PAGE = 200;
function parse<T>(
  validator: { check: (value: unknown) => value is T },
  value: unknown,
  message: string,
): T {
  if (!validator.check(value)) throw new HttpError(400, "bad_request", message);
  return value;
}
const ids = (input: unknown) => parse(params, input, "Invalid conversation ID");
export function conversationRoutes(app: FastifyInstance) {
  const service = app.conversations;
  app.get("/api/conversations", () => service.list());
  app.post("/api/conversations", async (request, reply) =>
    reply
      .code(201)
      .send(
        await service.create(
          parse(create, request.body, "Invalid conversation"),
        ),
      ),
  );
  app.get("/api/conversations/:id", (request) =>
    service.meta(ids(request.params).id),
  );
  app.post("/api/conversations/:id/messages", (request) =>
    service.submit(
      ids(request.params).id,
      parse(submit, request.body, "Invalid message"),
    ),
  );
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
  app.post("/api/conversations/:id/continue", (request) =>
    service.continueRun(
      ids(request.params).id,
      parse(resume, request.body, "Missing request ID").requestId,
    ),
  );
  app.patch("/api/conversations/:id", (request) =>
    service.update(
      ids(request.params).id,
      parse(update, request.body, "Invalid conversation update"),
    ),
  );
  app.delete("/api/conversations/:id", async (request, reply) => {
    await service.delete(ids(request.params).id);
    return reply.code(204).send();
  });
  app.get("/api/conversations/:id/entries", (request) => {
    const { min, max, order, limit } = parse(
      query,
      request.query,
      "Invalid entry bounds",
    );
    const count = limit === undefined ? undefined : Number(limit);
    if (count !== undefined && count > MAX_PAGE)
      throw new HttpError(
        400,
        "bad_request",
        `Limit must be between 1 and ${MAX_PAGE}`,
      );
    return service.entries(ids(request.params).id, {
      ...(min ? { min } : {}),
      ...(max ? { max } : {}),
      ...(order ? { order } : {}),
      ...(count ? { limit: count } : {}),
    });
  });
}
