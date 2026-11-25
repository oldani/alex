import { domainError } from "@alex/app/v1";
import { runGit } from "@alex/app/v1/node";

/**
 * Runs a Git write in the folder, with literal pathspecs. `paths` go through stdin
 * (`--pathspec-from-file=- --pathspec-file-nul`), so no path is read as an option or a glob. Another Git process
 * holding `index.lock` is `git_busy`: the owner can try again.
 */
export async function gitWrite(
  cwd: string,
  args: readonly string[],
  paths?: readonly string[],
): Promise<string> {
  const result = await runGit(
    [
      "--literal-pathspecs",
      ...args,
      ...(paths ? ["--pathspec-from-file=-", "--pathspec-file-nul"] : []),
    ],
    { cwd, ...(paths ? { input: paths.join("\0") } : {}) },
  );
  if (result.code) {
    if (result.stderr.includes("index.lock"))
      throw domainError(
        "git_busy",
        "Another Git process is running in this folder. Try again.",
      );
    throw new Error(result.stderr.trim() || "git failed");
  }
  return result.stdout.toString();
}

/** For commands without `--pathspec-from-file` (`git rm`): paths after `--`, 200 at a time. */
export async function gitWriteEach(
  cwd: string,
  args: readonly string[],
  paths: readonly string[],
) {
  for (let i = 0; i < paths.length; i += 200)
    await gitWrite(cwd, [...args, "--", ...paths.slice(i, i + 200)]);
}

/** Stages each path's changes, deletions included. Staging a conflicted path marks it resolved. */
export async function stage(cwd: string, paths: readonly string[]) {
  await gitWrite(cwd, ["add", "-A"], paths);
}

/** Puts each path's index entry back to HEAD's; before the first commit, takes it out of the index. */
export async function unstage(
  cwd: string,
  paths: readonly string[],
  hasHead: boolean,
) {
  if (hasHead) await gitWrite(cwd, ["restore", "--staged"], paths);
  else
    await gitWriteEach(
      cwd,
      ["rm", "--cached", "-r", "--quiet", "--ignore-unmatch"],
      paths,
    );
}
