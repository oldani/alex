import { realpath } from "node:fs/promises";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { GitStatus, ProjectBranches } from "@alex/protocol";
import type { ExecutionEnv } from "../agent/execution-env.js";
import { ProjectError } from "./errors.js";

const HEADS = "refs/heads/";
const REMOTES = "refs/remotes/";

export function createGit(hostEnv: ExecutionEnv) {
  async function run(cwd: string, args: string[]) {
    let stdout = "";
    const result = await hostEnv.exec(
      ["git", ...args],
      {
        cwd,
        timeout: 5,
        env: { GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" },
        onOutput: (text, _context, info) => {
          if (info.stream === "stdout") stdout += text;
        },
      },
      BACKGROUND_CONTEXT,
    );
    if (!result.ok) {
      if (result.error.code === "spawn_error") return null;
      throw new ProjectError(
        "git_unavailable",
        "Unable to read git information",
      );
    }
    return result.value.exitCode === 0 ? stdout : null;
  }
  async function detect(cwd: string) {
    const root = await run(cwd, ["rev-parse", "--show-toplevel"]);
    return root === null ? null : realpath(root.trimEnd());
  }
  async function status(cwd: string): Promise<GitStatus> {
    const output = await run(cwd, [
      "status",
      "--porcelain=v2",
      "--branch",
      "-z",
    ]);
    if (output === null) throw new ProjectError("not_git", "Not a git project");
    return parseStatus(output);
  }
  async function branches(cwd: string): Promise<ProjectBranches> {
    const output = await run(cwd, [
      "for-each-ref",
      "--format=%(refname)",
      HEADS,
      REMOTES,
    ]);
    if (output === null) throw new ProjectError("not_git", "Not a git project");
    const refs = output.split("\n").filter(Boolean);
    const current = await run(cwd, [
      "symbolic-ref",
      "--quiet",
      "--short",
      "HEAD",
    ]);
    return {
      current: current?.trimEnd() ?? null,
      local: refs
        .filter((ref) => ref.startsWith(HEADS))
        .map((ref) => ref.slice(HEADS.length)),
      remote: refs
        .filter((ref) => ref.startsWith(REMOTES) && !ref.endsWith("/HEAD"))
        .map((ref) => ref.slice(REMOTES.length)),
    };
  }
  return { detect, status, branches };
}
export type Git = ReturnType<typeof createGit>;

export function parseStatus(output: string): GitStatus {
  const status: GitStatus = { branch: null, head: "", dirty: false };
  // -z leaves branch headers NUL-delimited too. Rename records have an extra
  // path record; neither filenames nor newlines in them are parsed as headers.
  const records = output.split("\0");
  for (let i = 0; i < records.length; i++) {
    const record = records[i] ?? "";
    if (record.startsWith("# branch.head ")) {
      const branch = record.slice(14);
      status.branch = branch === "(detached)" ? null : branch;
    } else if (record.startsWith("# branch.oid ")) {
      const oid = record.slice(13);
      status.head = oid === "(initial)" ? "" : oid.slice(0, 7);
    } else if (record.startsWith("# branch.ab ")) {
      const match = /^# branch.ab \+(\d+) -(\d+)$/.exec(record);
      if (match) {
        status.ahead = Number(match[1]);
        status.behind = Number(match[2]);
      }
    } else if (record && !record.startsWith("#")) {
      status.dirty = true;
      if (record.startsWith("2 ")) i++;
    }
  }
  return status;
}
