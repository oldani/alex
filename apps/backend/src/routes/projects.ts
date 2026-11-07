import type { FastifyInstance } from "fastify";
import { compile, obj, opt, str, type Static } from "@earendil-works/pi-schema";
import type { AddProject, RenameProject, Equals } from "@alex/protocol";
import { HttpError } from "../http/errors.js";
const name = str({ minLength: 1, maxLength: 200, pattern: "\\S" });
const addSchema = obj({
  path: str({ minLength: 1, maxLength: 8192 }),
  name: opt(name),
});
const renameSchema = obj({ name });
true satisfies Equals<Static<typeof addSchema>, AddProject>;
true satisfies Equals<Static<typeof renameSchema>, RenameProject>;
const add = compile(addSchema);
const rename = compile(renameSchema);
const params = compile(obj({ id: str({ minLength: 1, maxLength: 200 }) }));
function projectId(input: unknown) {
  if (!params.check(input))
    throw new HttpError(400, "bad_request", "Invalid project id");
  return input.id;
}
export function projectRoutes(app: FastifyInstance) {
  app.get("/api/projects", () => app.projects.list());
  app.post("/api/projects", async (request, reply) => {
    if (!add.check(request.body))
      throw new HttpError(400, "bad_request", "Invalid project");
    const result = await app.projects.add(
      request.body.path,
      request.body.name?.trim(),
    );
    return reply.code(201).send(result);
  });
  app.patch("/api/projects/:id", async (request) => {
    if (!rename.check(request.body))
      throw new HttpError(400, "bad_request", "Enter a project name");
    return app.projects.rename(
      projectId(request.params),
      request.body.name.trim(),
    );
  });
  app.delete("/api/projects/:id", async (request, reply) => {
    await app.projects.remove(projectId(request.params));
    return reply.code(204).send();
  });
  app.get("/api/projects/:id/git", (request) =>
    app.projects.status(projectId(request.params)),
  );
  app.get("/api/projects/:id/branches", (request) =>
    app.projects.branches(projectId(request.params)),
  );
}
