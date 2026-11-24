import type { TargetInput } from "@plugins/reviews/contract";

/** What `/review <args>` asks for: a target when the arguments name one, and the rest as instructions. */
export type ReviewArgs = { target?: TargetInput; instructions: string };

/**
 * Parses `/review` arguments like the owner's pi extension: `uncommitted`, `commit <ref>`, `range <from>[..<to>]`, or
 * `branch <base>`, then instructions for this review. Anything else is all instructions.
 */
export function parseReviewArgs(args: string): ReviewArgs {
  const input = args.trim();
  const mode = input.match(/^\S+/)?.[0] ?? "";
  const rest = input.slice(mode.length).trim();
  const reference = rest.match(/^\S+/)?.[0] ?? "";
  const instructions = rest.slice(reference.length).trim();
  switch (mode.toLowerCase()) {
    case "uncommitted":
      return { target: { kind: "uncommitted" }, instructions: rest };
    case "commit":
      return reference
        ? { target: { kind: "commit", ref: reference }, instructions }
        : { instructions };
    case "range": {
      const [from, to] = reference.split("..");
      return from
        ? {
            target: { kind: "range", from, ...(to ? { to } : {}) },
            instructions,
          }
        : { instructions };
    }
    case "branch":
      return reference
        ? { target: { kind: "branch", base: reference }, instructions }
        : { instructions };
    default:
      return { instructions: input };
  }
}

/** The arguments of a composer text that is a `/review` command, or undefined. */
export function reviewCommand(text: string) {
  const match = text.trim().match(/^\/review(?:\s+([\s\S]*))?$/);
  return match ? (match[1] ?? "") : undefined;
}
