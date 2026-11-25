import { invalid } from "@alex/app/v1";
import { rm, stat } from "@alex/app/v1/node";
import { checkedPath } from "./paths.ts";
import type { WatchedFolder } from "./watch-folder.ts";

/** The owner's actions on a folder, in the order `folderView` forwards them. */
export const WRITE_METHODS = ["remove"] as const;

/** A path that isn't there: nothing to act on. */
function missingIsNull(error: unknown): null {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  if (code === "ENOENT" || code === "ENOTDIR") return null;
  throw error;
}

/** The write members of a folder object. Each runs in the folder's write queue and replies after its refresh. */
export function folderWrites(folder: () => WatchedFolder) {
  return {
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
