import {
  followNative,
  invalid,
  ownerMethods,
  type Ctx,
  type Reference,
  type Self,
} from "@alex/app/v1";
import { listFiles, withoutAbortSignal } from "@alex/app/v1/node";
import type { FileDiff, FilesData, Stage } from "./contract.ts";
import * as git from "./git/read.ts";
import { diskSide, validPath } from "./paths.ts";
import type { WatchedFolder } from "./watch-folder.ts";
import { folderWrites, WRITE_METHODS } from "./writes.ts";

/** The members of a folder object (`FilesData`, `ProjectFolder`) for the folder `open` watches. */
export function serveFolder(self: Self, open: () => Promise<WatchedFolder>) {
  const native = self.open(open, (folder, _reason, ctx) => folder.close(ctx));
  const state = followNative(
    self,
    (changed) => native.value.subscribe(changed),
    () => native.value.state,
  );
  const cwd = () => native.value.cwd;
  return {
    folder: native,
    members: {
      repo: self.derive([state], ([s]) => s.repo),
      revision: self.derive([state], ([s]) => s.revision),
      changes: self.derive([state], ([s]) => s.changes),
      truncated: self.derive([state], ([s]) => s.truncated),
      staged: self.derive([state], ([s]) => s.staged),
      async files() {
        const listing = await listFiles(native.value.env(cwd()), cwd());
        return {
          paths: listing.entries
            .filter((e) => e.kind === "file")
            .map((e) => e.path),
          truncated: listing.truncated,
        };
      },
      /** A file that is gone is `missing`: a definitive answer, not a failure. */
      read: async ({ path }: { path: string }) => diskSide(cwd(), path),
      async diff({
        path,
        commit,
        stage,
      }: {
        path: string;
        commit?: string;
        stage?: Stage;
      }): Promise<FileDiff> {
        validPath(path);
        if (commit && stage)
          throw invalid("args", "Pass either commit or stage");
        if (!commit) {
          // Before the first commit, or outside git, HEAD has no files. An untracked file has no index entry.
          const [old, current] = await Promise.all([
            stage === "unstaged"
              ? git.indexSide(cwd(), path)
              : git.blobSide(cwd(), "HEAD", path),
            stage === "staged"
              ? git.indexSide(cwd(), path)
              : diskSide(cwd(), path),
          ]);
          return { path, old, new: current };
        }
        const { hash, parent } = await git.resolveCommit(cwd(), commit);
        const [old, current] = await Promise.all([
          git.blobSide(cwd(), parent, path),
          git.blobSide(cwd(), hash, path),
        ]);
        return { path, old, new: current };
      },
      log: async ({ skip, limit }: { skip: number; limit: number }) =>
        git.log(cwd(), skip, limit),
      commit: async ({ hash }: { hash: string }) => git.commit(cwd(), hash),
      refresh: async () => {
        await native.value.refresh();
        return null;
      },
      ...folderWrites(() => native.value),
      watch: async (_: object, ctx: Ctx) => {
        await native.value.watch(withoutAbortSignal(ctx));
        return null;
      },
      unwatch: async (_: object, ctx: Ctx) => {
        await native.value.unwatch(ctx);
        return null;
      },
    },
  };
}

/** An owner's view of a folder object, keeping it watched while held with `watch`. */
export function folderView(
  self: Self,
  data: Reference<typeof FilesData>,
  watch: boolean,
) {
  if (watch)
    self.open(
      async (ctx) => {
        await data.watch({}, withoutAbortSignal(ctx));
        return null;
      },
      async (_, _reason, ctx) => {
        await data.unwatch({}, ctx);
      },
    );
  return {
    variant: "owner" as const,
    members: {
      repo: data.repo,
      revision: data.revision,
      changes: data.changes,
      truncated: data.truncated,
      staged: data.staged,
      ...ownerMethods(data, [
        "files",
        "read",
        "diff",
        "log",
        "commit",
        "refresh",
        ...WRITE_METHODS,
      ]),
    },
  };
}
