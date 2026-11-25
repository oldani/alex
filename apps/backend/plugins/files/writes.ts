import { invalid } from "@alex/app/v1";
import { commitId, rm, stat } from "@alex/app/v1/node";
import * as git from "./git/write.ts";
import { checkedPath } from "./paths.ts";
import type { WatchedFolder } from "./watch-folder.ts";

/** The owner's actions on a folder, in the order `folderView` forwards them. */
export const WRITE_METHODS = [
  "remove",
  "stage",
  "unstage",
  "discard",
  "createCommit",
] as const;

/** A path that isn't there: nothing to act on. */
function missingIsNull(error: unknown): null {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  if (code === "ENOENT" || code === "ENOTDIR") return null;
  throw error;
}

/** The write members of a folder object. Each runs in the folder's write queue and replies after its refresh. */
export function folderWrites(folder: () => WatchedFolder) {
  /** Runs `fn` in the write queue on paths `checkedPath` accepted. */
  const onPaths = (
    paths: readonly string[],
    fn: (cwd: string, paths: readonly string[]) => Promise<unknown>,
  ) =>
    folder().write(async () => {
      const { cwd } = folder();
      for (const path of paths) await checkedPath(cwd, path);
      await fn(cwd, paths);
      return null;
    });
  return {
    createCommit: ({
      message,
      all,
    }: {
      message: string;
      all?: boolean | undefined;
    }) =>
      folder().write(() =>
        git.createCommit(folder().cwd, message, all ?? false),
      ),
    stage: ({ paths }: { paths: string[] }) => onPaths(paths, git.stage),
    discard: ({ paths, scope }: { paths: string[]; scope: git.DiscardScope }) =>
      onPaths(paths, (cwd, paths) => git.discard(cwd, paths, scope)),
    unstage: ({ paths }: { paths: string[] }) =>
      onPaths(paths, async (cwd, paths) =>
        git.unstage(cwd, paths, (await commitId(cwd, "HEAD")) !== null),
      ),
    remove: ({ path }: { path: string }) =>
      folder().write(async () => {
        const target = await checkedPath(folder().cwd, path);
        const info = await stat(target).catch(missingIsNull);
        if (!info) return null;
        if (info.isDirectory())
          throw invalid("args", "Only files can be deleted");
        // A symlink goes, not its target; `checkedPath` refused links that leave the folder.
        await rm(target);
        return null;
      }),
  };
}
