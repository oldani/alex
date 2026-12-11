import type { Repo } from "@plugins/files/contract";
import type { Project, ProjectId } from "@alex/app/v1";

/** What the composer's branch picker shows. */
export type GitBranchControl =
  /** The project's checkout: picking a branch checks it out. */
  | {
      kind: "switch";
      project: ProjectId;
      branch: string | null;
      head: string | null;
      switchBranch(name: string): Promise<unknown>;
    }
  /** A new worktree: picking only sets the branch it starts from. */
  | {
      kind: "base";
      project: ProjectId;
      base: string;
      setBase(name: string): void;
      error: string;
    }
  /** Read-only: a scratch folder, a folder outside git, a conversation's worktree. */
  | {
      kind: "fixed";
      icon: "branch" | "folder" | "scratch";
      label: string;
      reason: string;
    };

export const shortHash = (hash: string | null | undefined) =>
  hash ? hash.slice(0, 7) : "";

/** The branch, or `detached a41c9e2`. */
export const branchLabel = (branch: string | null, head: string | null) =>
  branch ?? (head ? `detached ${shortHash(head)}` : "");

export function gitBranchControl(input: {
  project: Project | undefined;
  repo: Repo | undefined;
  worktree: boolean;
  base: string;
  setBase(name: string): void;
  baseError: string;
  switchBranch(name: string): Promise<unknown>;
}): GitBranchControl | undefined {
  const { project, repo } = input;
  if (!project)
    return {
      kind: "fixed",
      icon: "scratch",
      label: "Scratch folder",
      reason: "No branch — files stay with this conversation",
    };
  if (project.kind !== "git" || repo === null)
    return {
      kind: "fixed",
      icon: "folder",
      label: project.name,
      reason: "Not a git folder",
    };
  if (repo === undefined) return undefined;
  return input.worktree
    ? {
        kind: "base",
        project: project.id,
        base: input.base,
        setBase: input.setBase,
        error: input.baseError,
      }
    : {
        kind: "switch",
        project: project.id,
        branch: repo.branch,
        head: repo.head,
        switchBranch: input.switchBranch,
      };
}
