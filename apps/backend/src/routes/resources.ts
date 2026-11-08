import type { FastifyInstance } from "fastify";
import { compile, obj, opt, str, type Static } from "@earendil-works/pi-schema";
import type { Equals, ExpandCommandBody } from "@alex/protocol";
import { HttpError } from "../http/errors.js";

const MAX_LIMIT = 100;
const idPattern = "^[1-9]\\d*$";
const conversationParams = compile(obj({ id: str({ pattern: idPattern }) }));
const projectParams = compile(
  obj({ id: str({ minLength: 1, maxLength: 200 }) }),
);
const filesQuery = compile(
  obj({
    q: opt(str({ maxLength: 4096 })),
    limit: opt(str({ pattern: "^[1-9]\\d{0,2}$" })),
  }),
);
const sourceQuery = compile(
  obj({
    projectId: opt(str({ minLength: 1, maxLength: 200 })),
    conversationId: opt(str({ pattern: idPattern })),
  }),
);
const expandSchema = obj({
  projectId: opt(str({ minLength: 1, maxLength: 200 })),
  conversationId: opt(str({ pattern: idPattern })),
  text: str({ minLength: 2, maxLength: 100_000, pattern: "^/" }),
});
true satisfies Equals<Static<typeof expandSchema>, ExpandCommandBody>;
const expandBody = compile(expandSchema);

function parse<T>(
  validator: { check: (value: unknown) => value is T },
  value: unknown,
  message: string,
): T {
  if (!validator.check(value)) throw new HttpError(400, "bad_request", message);
  return value;
}

export function resourceRoutes(app: FastifyInstance) {
  /** The cwd whose project resources apply; `null` for global resources only (scratch, or no source). */
  async function resourceCwd(source: {
    projectId?: string | undefined;
    conversationId?: string | undefined;
  }) {
    if (source.projectId && source.conversationId)
      throw new HttpError(
        400,
        "bad_request",
        "Pass a project or a conversation, not both",
      );
    if (source.conversationId) {
      const { cwd, scratch } = await app.conversations.location(
        source.conversationId,
      );
      return scratch ? null : cwd;
    }
    if (source.projectId)
      return (await app.projects.requireAvailable(source.projectId)).path;
    return null;
  }
  function search(cwd: string, query: unknown) {
    const { q, limit } = parse(filesQuery, query, "Invalid file search");
    const count = limit === undefined ? 20 : Number(limit);
    if (count > MAX_LIMIT)
      throw new HttpError(
        400,
        "bad_request",
        `Limit must be between 1 and ${MAX_LIMIT}`,
      );
    return app.files.search(cwd, q ?? "", count);
  }

  app.get("/api/conversations/:id/files", async (request) => {
    const { id } = parse(
      conversationParams,
      request.params,
      "Invalid conversation ID",
    );
    const { cwd } = await app.conversations.location(id);
    if (!cwd) return { items: [], truncated: false };
    return search(cwd, request.query);
  });
  app.get("/api/projects/:id/files", async (request) => {
    const { id } = parse(projectParams, request.params, "Invalid project id");
    return search(
      (await app.projects.requireAvailable(id)).path,
      request.query,
    );
  });
  app.get("/api/resources", async (request) =>
    app.resources.describe(
      await resourceCwd(
        parse(sourceQuery, request.query, "Invalid resource source"),
      ),
    ),
  );
  app.post("/api/commands/expand", async (request) => {
    const body = parse(expandBody, request.body, "Invalid command");
    const text = app.resources.expand(await resourceCwd(body), body.text);
    if (text === undefined)
      throw new HttpError(404, "unknown_command", "Unknown command");
    return { text };
  });
}
