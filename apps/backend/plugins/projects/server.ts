import {
  defineFacet,
  requireOwner,
  defineTable,
  str,
  num,
  int,
  bool,
  query,
  forbidden,
  isOwner,
  PluginError,
} from "@alex/app/v1";
import {
  randomUUID,
  basename,
  realpath,
  stat,
  canonicalHome,
  expandPath,
  displayPath,
  createGit,
  NodeExecutionEnv,
  listDirectories,
} from "@alex/app/v1/node";
import { ServerInfo } from "@alex/app/v1/server";
import { createFileSearch } from "./files.ts";
import { ProjectData, Projects } from "./contract.ts";
const Rows = defineTable("projects", {
  version: 1,
  columns: {
    id: str(),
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
const folder = async (path: string) =>
  stat(path).then(
    (i) => i.isDirectory(),
    () => false,
  );
export default defineFacet((host) => {
  host.serve(ProjectData, (_, self) => {
    const info = self.get(ServerInfo, {});
    const rows = self.table(Rows);
    const listing = self.query(
      rows,
      query(Rows).orderBy((r) => r.last_used_at, "desc"),
      10000,
    );
    const git = createGit(new NodeExecutionEnv({ cwd: "/" }));
    const search = self.open(
      async () =>
        createFileSearch({
          createEnv: (cwd) => new NodeExecutionEnv({ cwd }),
          home: await canonicalHome(),
        }),
      () => {},
    );
    const home = self.open(
      async () => canonicalHome(),
      () => {},
    );
    const missing = self.follow(async (observer, ctx) => {
      async function read() {
        return Object.fromEntries(
          await Promise.all(
            listing.value.map(
              async (r) => [r.path, !(await folder(r.path))] as const,
            ),
          ),
        );
      }
      let stopped = false;
      let chain = Promise.resolve();
      const changed = () => {
        chain = chain
          .then(async () => {
            const value = await read();
            if (!stopped)
              observer.advance(
                { kind: "value", value, ops: [["r", value]], retired: false },
                ctx,
              );
          })
          .catch(() => {});
      };
      const watch = await listing.watch(ctx);
      watch.start(async () => changed());
      const timer = setInterval(changed, 10000);
      timer.unref();
      return {
        value: await read(),
        detach: async () => {
          stopped = true;
          clearInterval(timer);
          await watch.stop();
          await chain;
        },
      };
    });
    // Row changes publish in the transaction's commit, not after an asynchronous filesystem poll.
    const projects = self.derive([listing, missing], ([rows, missing]) =>
      rows.map((r) => ({
        id: r.id,
        name: r.name,
        path: r.path,
        displayPath: displayPath(r.path, home.value),
        kind: r.kind === "git" ? ("git" as const) : ("folder" as const),
        missing: missing[r.path] ?? false,
        lastUsedAt: r.last_used_at || null,
      })),
    );
    async function row(id: string, ctx: Parameters<typeof rows.get>[1]) {
      const found = await rows.get({ id }, ctx);
      if (!found)
        throw new PluginError("project_not_found", "Project not found");
      return found;
    }
    async function path(id: string, ctx: Parameters<typeof rows.get>[1]) {
      const found = await row(id, ctx);
      if (!(await folder(found.path)))
        throw new PluginError("not_a_folder", "Project folder not found");
      return found.path;
    }
    const wire = async (r: Awaited<ReturnType<typeof row>>) => ({
      id: r.id,
      name: r.name,
      path: r.path,
      displayPath: displayPath(r.path, await canonicalHome()),
      kind: r.kind === "git" ? ("git" as const) : ("folder" as const),
      missing: !(await folder(r.path)),
      lastUsedAt: r.last_used_at || null,
    });
    async function gitPath(id: string, ctx: Parameters<typeof rows.get>[1]) {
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
      if (!root) throw new PluginError("not_git", "Not a git project");
      return cwd;
    }
    return {
      projects,
      add: async ({ path: input, name }, ctx) => {
        let cwd: string;
        try {
          cwd = await realpath(expandPath(input, await canonicalHome()));
        } catch {
          throw new PluginError("not_a_folder", "Choose an existing folder");
        }
        if (!(await folder(cwd)))
          throw new PluginError("not_a_folder", "Choose a folder");
        const root = await git.detect(cwd);
        const id = randomUUID();
        await self.tx(async (tx) => {
          const existing = listing.value.find((r) => r.path === cwd);
          if (existing)
            throw new PluginError("project_exists", "Already added", {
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
        return wire(await row(id, ctx));
      },
      rename: async ({ id, name }, ctx) => {
        await row(id, ctx);
        await self.tx(
          (tx) => tx.update(rows, { id }, { name: name.trim() }),
          ctx,
        );
        return wire(await row(id, ctx));
      },
      remove: async ({ id }, ctx) => {
        await row(id, ctx);
        await self.tx((tx) => tx.delete(rows, { id }), ctx);
        return null;
      },
      touch: async ({ id }, ctx) => {
        await self.tx(
          (tx) => tx.update(rows, { id }, { last_used_at: Date.now() }),
          ctx,
        );
        return null;
      },
      git: async ({ id }, ctx) => git.status(await gitPath(id, ctx)),
      branches: async ({ id }, ctx) => git.branches(await gitPath(id, ctx)),
      directories: async ({ path }) => listDirectories(path),
      files: async ({ id, query }, ctx) =>
        search.value.search(id ? await path(id, ctx) : info.home.value, query),
    };
  });
  host.serve(Projects, (_, principal, self) => {
    if (!isOwner(principal)) throw forbidden("Owner required");
    const data = self.get(ProjectData, {});
    return {
      variant: "owner",
      members: {
        projects: data.projects,
        add: (args, ctx) => {
          requireOwner(ctx.principal);
          return data.add(args, ctx);
        },
        rename: (args, ctx) => {
          requireOwner(ctx.principal);
          return data.rename(args, ctx);
        },
        remove: (args, ctx) => {
          requireOwner(ctx.principal);
          return data.remove(args, ctx);
        },
        touch: (args, ctx) => {
          requireOwner(ctx.principal);
          return data.touch(args, ctx);
        },
        git: (args, ctx) => {
          requireOwner(ctx.principal);
          return data.git(args, ctx);
        },
        branches: (args, ctx) => {
          requireOwner(ctx.principal);
          return data.branches(args, ctx);
        },
        directories: (args, ctx) => {
          requireOwner(ctx.principal);
          return data.directories(args, ctx);
        },
        files: (args, ctx) => {
          requireOwner(ctx.principal);
          return data.files(args, ctx);
        },
      },
    };
  });
});
