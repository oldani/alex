import type { FastifyInstance } from "fastify";
import { compile, obj, opt, str } from "@earendil-works/pi-schema";
import { HttpError } from "../http/errors.js";
import { listDirectories } from "../fs/directories.js";
const query = compile(
  obj({ path: opt(str({ minLength: 1, maxLength: 8192 })) }),
);
export function directoryRoutes(app: FastifyInstance) {
  app.get("/api/fs/directories", async (request) => {
    if (!query.check(request.query))
      throw new HttpError(400, "bad_request", "Invalid folder path");
    return listDirectories(request.query.path);
  });
}
