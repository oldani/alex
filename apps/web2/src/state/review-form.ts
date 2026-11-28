import type { TargetInput } from "@plugins/reviews/contract";
import { RUBRIC } from "@plugins/reviews/prompt";

/** What `/review <args>` asks for: a target when the arguments name one, the rest as instructions. */
export type ReviewRequest = { target?: TargetInput; instructions: string };

/** `uncommitted`, `commit <ref>`, `range <from>[..<to>]` or `branch <base>`, then instructions; else all instructions. */
export function parseReviewArgs(args: string): ReviewRequest {
  const input = args.trim();
  const mode = input.match(/^\S+/)?.[0] ?? "";
  const rest = input.slice(mode.length).trim();
  const ref = rest.match(/^\S+/)?.[0] ?? "";
  const instructions = rest.slice(ref.length).trim();
  switch (mode.toLowerCase()) {
    case "uncommitted":
      return { target: { kind: "uncommitted" }, instructions: rest };
    case "commit":
      return ref
        ? { target: { kind: "commit", ref }, instructions }
        : { instructions };
    case "range": {
      const [from, to] = ref.split("..");
      return from
        ? {
            target: { kind: "range", from, ...(to ? { to } : {}) },
            instructions,
          }
        : { instructions };
    }
    case "branch":
      return ref
        ? { target: { kind: "branch", base: ref }, instructions }
        : { instructions };
    default:
      return { instructions: input };
  }
}

/** The arguments of a composer text that is a `/review` command, or `undefined`. */
export function reviewCommand(text: string) {
  const match = text.trim().match(/^\/review(?:\s+([\s\S]*))?$/);
  return match ? (match[1] ?? "") : undefined;
}

/** The base a branch review compares against: the worktree's base, else `main` or `master`. */
export function defaultBase(
  worktreeBase: string | undefined,
  local: readonly string[] | undefined,
) {
  if (worktreeBase) return worktreeBase;
  return ["main", "master"].find((name) => local?.includes(name));
}

/**
 * What a new review starts on: uncommitted changes when there are any, else the branch against its base when the
 * conversation has a worktree or is on another branch, else the latest commit.
 */
export function defaultTarget(state: {
  changes: number;
  worktree: boolean;
  branch: string | null | undefined;
  base: string | undefined;
  latest: string | undefined;
}): TargetInput | undefined {
  if (state.changes > 0) return { kind: "uncommitted" };
  if (
    state.base &&
    (state.worktree || (state.branch && state.branch !== state.base))
  )
    return { kind: "branch", base: state.base };
  if (state.latest) return { kind: "commit", ref: state.latest };
  return undefined;
}

/** What Report back asks the reviewer. */
export const REPORT_BACK =
  "Report back now: call `report_review` with your open and fixed findings.";

/** A user message carrying a review's report: the text around it, the review, and the report. */
export function splitReport(text: string) {
  const match = text.match(
    /<review-report conversation="([^"]*)">\n?([\s\S]*?)\n?<\/review-report>/,
  );
  if (!match || match.index === undefined) return undefined;
  return {
    before: text.slice(0, match.index).trim(),
    conversation: match[1] ?? "",
    report: match[2] ?? "",
    after: text.slice(match.index + match[0].length).trim(),
  };
}

const INSTRUCTIONS = "\n\nInstructions for this review:\n\n";
/** A review's first message: its heading and the owner's instructions; the rest is the prompt. */
export function splitReviewPrompt(text: string) {
  if (!text.startsWith("Review ") || !text.includes(RUBRIC)) return undefined;
  const at = text.lastIndexOf(INSTRUCTIONS);
  return {
    heading: text.slice(0, text.indexOf("\n")).trim(),
    instructions: at === -1 ? "" : text.slice(at + INSTRUCTIONS.length).trim(),
  };
}
