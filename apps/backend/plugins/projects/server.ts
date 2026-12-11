import { realpath } from "node:fs/promises";
import { basename } from "node:path";
import { randomUUID } from "node:crypto";
import {
  defineFacet,
  requireOwner,
  ownerMethods,
  defineTable,
  domainError,
  str,
  num,
  int,
  bool,
  query,
  eq,
  type Project,
  type ProjectId,
} from "@alex/app/v1";
import {
  isFolder as folder,
  followMissingFolders,
  canonicalHome,
  expandPath,
  displayPath,
  listDirectories,
  createEnvironments,
  createFileSearch,
} from "@alex/app/v1/node";
import { ServerInfo, ProjectData } from "@alex/app/v1/server";
import * as git from "./git.ts";
import { Projects } from "./contract.ts";
const Rows = defineTable("projects", {
  version: 1,
  columns: {
    id: str<ProjectId>(),
    name: str(),
    path: str(),
    kind: str(),
    git_root: str(),
    created_at: num(),
    last_used_at: int({ default: 0 }),
    trusted: bool({ default: false }),
  },
  key: ["id"],
});
type Row = {
  id: ProjectId;
  name: string;
  path: string;
  kind: string;
  last_used_at: number;
};
const toProject = (r: Row, home: string, missing: boolean): Project => ({
  id: r.id,
  name: r.name,
  path: r.path,
  displayPath: displayPath(r.path, home),
  kind: r.kind === "git" ? "git" : "folder",
  missing,
  lastUsedAt: r.last_used_at || null,
});
export default defineFacet((host) => {
  host.serve(ProjectData, (_, self) => {
    const info = self.get(ServerInfo, {});
    const rows = self.table(Rows);
    const listing = self.query(
      rows,
      query(Rows).orderBy((r) => r.last_used_at, "desc"),
      10000,
    );
    const home = self.open(
      async () => canonicalHome(),
      () => {},
    );
    // `@` completion runs in the pi-env daemon.
    const search = self.open(
      async () => {
        const environments = createEnvironments(console.error);
        const files = createFileSearch({
          createEnv: environments.createEnv,
          home: home.value,
        });
        return { files, environments };
      },
      async ({ files, environments }) => {
        files.close();
        await environments.close();
      },
    );
    const missing = followMissingFolders(
      self,
      listing,
      () => info.missingFolderPollMs.value,
      (rows) => rows.map((r) => r.path),
    );
    // Row changes publish in the transaction's commit, not after an asynchronous filesystem poll.
    const projects = self.derive([listing, missing], ([rows, missing]) =>
      rows.map((r) => toProject(r, home.value, missing[r.path] ?? false)),
    );
    type Context = Parameters<typeof rows.get>[1];
    async function row(id: ProjectId, ctx: Context) {
      const found = await rows.get({ id }, ctx);
      if (!found) throw domainError("project_not_found", "Project not found");
      return found;
    }
    async function path(id: ProjectId, ctx: Context) {
      const found = await row(id, ctx);
      if (!(await folder(found.path)))
        throw domainError("not_a_folder", "Project folder not found");
      return found.path;
    }
    async function answer(id: ProjectId, ctx: Context) {
      const found = await row(id, ctx);
      return toProject(found, home.value, !(await folder(found.path)));
    }
    async function gitPath(id: ProjectId, ctx: Context) {
      const cwd = await path(id, ctx);
      const root = await git.detect(cwd);
      await self.tx(
        (tx) =>
          tx.update(
            rows,
            { id },
            { kind: root ? "git" : "folder", git_root: root ?? "" },
          ),
        ctx,
      );
      if (!root) throw domainError("not_git", "Not a git project");
      return cwd;
    }
    /** Changes an existing project in one transaction; an absent one is `project_not_found`. */
    async function change(
      id: ProjectId,
      write: Parameters<typeof self.tx>[0],
      ctx: Context,
    ) {
      await self.tx(async (tx) => {
        if (!(await tx.get(rows, { id })))
          throw domainError("project_not_found", "Project not found");
        await write(tx);
      }, ctx);
    }
    return {
      projects,
      add: async ({ path: input, name }, ctx) => {
        let cwd: string;
        try {
          cwd = await realpath(expandPath(input, home.value));
        } catch {
          throw domainError("not_a_folder", "Choose an existing folder");
        }
        if (!(await folder(cwd)))
          throw domainError("not_a_folder", "Choose a folder");
        const root = await git.detect(cwd);
        const id = randomUUID() as ProjectId;
        await self.tx(async (tx) => {
          // Checked against committed rows under the object's line, so concurrent adds of one folder add it once.
          const [existing] = (
            await tx.page(
              rows,
              query(Rows).where((r) => eq(r.path, cwd)),
              1,
            )
          ).items;
          if (existing)
            throw domainError("project_exists", "Already added", {
              projectId: existing.id,
            });
          tx.put(rows, {
            id,
            name: name?.trim() ?? (basename(cwd) || cwd),
            path: cwd,
            kind: root ? "git" : "folder",
            git_root: root ?? "",
            created_at: Date.now(),
            last_used_at: 0,
          });
        }, ctx);
        return answer(id, ctx);
      },
      rename: async ({ id, name }, ctx) => {
        await change(
          id,
          (tx) => tx.update(rows, { id }, { name: name.trim() }),
          ctx,
        );
        return answer(id, ctx);
      },
      remove: async ({ id }, ctx) => {
        await change(id, (tx) => tx.delete(rows, { id }), ctx);
        return null;
      },
      touch: async ({ id }, ctx) => {
        await change(
          id,
          (tx) => tx.update(rows, { id }, { last_used_at: Date.now() }),
          ctx,
        );
        return null;
      },
      branches: async ({ id }, ctx) => git.branches(await gitPath(id, ctx)),
      directories: async ({ path }) => listDirectories(path),
      files: async ({ id, query }, ctx) =>
        search.value.files.search(
          id ? await path(id, ctx) : info.home.value,
          query,
          ctx,
        ),
    };
  });
  host.serve(Projects, (_, principal, self) => {
    requireOwner(principal);
    const data = self.get(ProjectData, {});
    return {
      projects: data.projects,
      ...ownerMethods(data, [
        "add",
        "rename",
        "remove",
        "touch",
        "branches",
        "directories",
        "files",
      ]),
    };
  });
});
