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
