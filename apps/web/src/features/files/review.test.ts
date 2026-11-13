import { expect, it } from "vitest";
import type { ReviewComment } from "@plugins/chat/contract";
import { reviewMessage, outdated } from "./review";
const comment = (path: string, start: number): ReviewComment => ({
  id: "id",
  path,
  view: "diff",
  side: "additions",
  start,
  end: start,
  quote: "export function run() {",
  text: "Add a docstring.",
  createdAt: 0,
});
it("formats sorted comments, quotes, ranges, removed lines and typed text", () => {
  const a = {
    ...comment("src/a.ts", 12),
    end: 14,
    side: "deletions" as const,
    quote: "const x = 1;\nconst y = 2;",
    text: "Rename these.",
  };
  expect(reviewMessage("Please review.", [comment("src/b.ts", 3), a])).toBe(
    "Please review.\n\nReview comments:\n\nsrc/a.ts:12-14 (removed lines)\n> const x = 1;\n> const y = 2;\nRename these.\n\nsrc/b.ts:3\n> export function run() {\nAdd a docstring.",
  );
  expect(reviewMessage("", [comment("a", 1)])).toMatch(/^Review comments:/);
  expect(reviewMessage("typed only", [])).toBe("typed only");
});
it("detects outdated quotes against the selected side and inclusive range", () => {
  const c = { ...comment("a", 2), end: 3, quote: "two\nthree" };
  expect(outdated(c, "one\ntwo\nthree\nfour")).toBe(false);
  expect(outdated(c, "one\nchanged\nthree")).toBe(true);
  expect(outdated(c, undefined)).toBe(false);
});
