import { listFiles, type ExecutionEnv } from "@alex/app/v1/node";
import type { FileDiff } from "./contract.ts";
import * as git from "./git.ts";
import { diskSide, validPath } from "./paths.ts";

export function folderMethods(
  checkout: () => string,
  env: (cwd: string) => ExecutionEnv,
) {
  return {
    async files() {
      const cwd = checkout();
      const listing = await listFiles(env(cwd), cwd);
      return {
        paths: listing.entries
          .filter((e) => e.kind === "file")
          .map((e) => e.path),
        truncated: listing.truncated,
      };
    },
    /** A file that is gone is `missing`: a definitive answer, not a failure. */
    read: ({ path }: { path: string }) => diskSide(checkout(), path),
    async diff({
      path,
      commit,
    }: {
      path: string;
      commit?: string;
    }): Promise<FileDiff> {
      const cwd = checkout();
      validPath(path);
      if (!commit) {
        // Before the first commit, or outside git, HEAD has no files.
        const [old, current] = await Promise.all([
          git.blobSide(cwd, "HEAD", path),
          diskSide(cwd, path),
        ]);
        return { path, old, new: current };
      }
      const { hash, parent } = await git.resolveCommit(cwd, commit);
      const [old, current] = await Promise.all([
        git.blobSide(cwd, parent, path),
        git.blobSide(cwd, hash, path),
      ]);
      return { path, old, new: current };
    },
    log: ({ skip, limit }: { skip: number; limit: number }) =>
      git.log(checkout(), skip, limit),
    commit: ({ hash }: { hash: string }) => git.commit(checkout(), hash),
  };
}
