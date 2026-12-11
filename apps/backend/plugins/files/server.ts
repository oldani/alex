import { realpath } from "node:fs/promises";
import {
  defineFacet,
  domainError,
  ownerMethods,
  requireOwner,
  type Ctx,
  type ConversationId,
} from "@alex/app/v1";
import { gitRoot, isFolder, NodeExecutionEnv } from "@alex/app/v1/node";
import { ProjectData } from "@alex/app/v1/server";
import { Catalog } from "../conversations/contract.ts";
import { StatusStore } from "../status/contract.ts";
import { ProjectFiles, ProjectFolder } from "./contract.ts";
import { folderView, serveFolder } from "./folder.ts";
import * as git from "./git/switch.ts";
import { watchFolder } from "./watch-folder.ts";

/** The real path of the work tree root at `cwd`, or `null` outside one (or when the folder is gone). */
async function workTree(cwd: string) {
  const root = await gitRoot(cwd).catch(() => null);
  return root === null ? null : realpath(root).catch(() => null);
}

export default defineFacet((host) => {
  host.serve(ProjectFolder, ({ project }, self) => {
    const projects = self.get(ProjectData, {}),
      statuses = self.get(StatusStore, {}),
      catalog = self.get(Catalog, {});
    const { folder, members } = serveFolder(self, async () => {
      const row = projects.projects.value.find((row) => row.id === project);
      if (!row) throw domainError("project_not_found", "Project not found");
      if (!(await isFolder(row.path)))
        throw domainError("not_a_folder", "Project folder not found");
      const folder = watchFolder(
        row.path,
        (cwd) => new NodeExecutionEnv({ cwd }),
      );
      // A preview's first state is the folder's, not an empty placeholder.
      await folder.refresh();
      return folder;
    });
    /**
     * Refuses while a conversation working in this work tree runs a turn: a git branch switch would change its files
     * under it. A conversation in its own worktree has another work tree, so it doesn't count.
     */
    async function refuseWhileWorking(cwd: string, ctx: Ctx) {
      const root = await workTree(cwd);
      const working = Object.entries(statuses.statuses.value)
        .filter(([, status]) => status.working)
        // Statuses are keyed by conversation.
        .map(([id]) => id as ConversationId);
      for (const id of working) {
        const row = await catalog.get({ id }, ctx).catch(() => null);
        if (row && root !== null && (await workTree(row.cwd)) === root)
          throw domainError(
            "conversation_busy",
            `"${row.title}" is working in this checkout. Wait for it to finish, or stop it.`,
          );
      }
    }
    return {
      ...members,
      switchBranch: ({ name }: { name: string }, ctx: Ctx) =>
        folder.value.write(async () => {
          await refuseWhileWorking(folder.value.cwd, ctx);
          await git.switchBranch(folder.value.cwd, name);
          return null;
        }),
    };
  });
  host.serve(ProjectFiles, ({ project, watch }, principal, self) => {
    requireOwner(principal);
    const data = self.get(ProjectFolder, { project });
    const view = folderView(self, data, watch);
    return {
      ...view,
      ...ownerMethods(data, ["switchBranch"]),
    };
  });
});
