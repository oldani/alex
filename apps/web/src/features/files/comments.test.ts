import { expect, it } from "vitest";
import type { ReviewComment } from "@plugins/chat/contract";
import {
  anchor,
  commentsMessage,
  onUncommitted,
  splitComments,
} from "./comments";

const at = (start: number, end: number, quote: string, commit?: string) => ({
  start,
  end,
  quote,
  commit: commit ?? null,
});

it("finds a comment's lines where they are now, or reports them gone", () => {
  const text = "a\nb\nc\nd";
  // Unchanged.
  expect(anchor(at(2, 3, "b\nc"), text)).toEqual({ start: 2, end: 3 });
  // Moved down by lines inserted above.
  expect(anchor(at(2, 3, "b\nc"), "new\nnew\na\nb\nc\nd")).toEqual({
    start: 4,
    end: 5,
  });
  // Outdated: the lines changed.
  expect(anchor(at(2, 3, "b\nc"), "a\nB\nc\nd")).toBeNull();
  // Of two places, the one nearest where it was.
  expect(anchor(at(5, 5, "x"), "x\n-\n-\n-\n-\nx\n-")).toEqual({
    start: 6,
    end: 6,
  });
  // A commit never changes: its comments never move.
  expect(anchor(at(2, 3, "b\nc", "abc1234"), "other")).toEqual({
    start: 2,
    end: 3,
  });
});

const comment = (fields: Partial<ReviewComment>): ReviewComment => ({
  id: "id",
  path: "src/a.ts",
  view: "diff",
  stage: null,
  commit: null,
  side: "additions",
  start: 1,
  end: 1,
  quote: "a",
  text: "",
  createdAt: 0,
  ...fields,
});

it("writes comments after the typed text, in order, and reads them back", () => {
  const comments = [
    comment({
      id: "b",
      path: "src/b.md",
      start: 3,
      end: 4,
      quote: "x ```y```\nz",
      text: "Fence this",
      stage: "staged",
    }),
    comment({ id: "c", path: "src/a.ts", start: 9, end: 9, view: "file" }),
    comment({
      id: "a",
      path: "src/a.ts",
      start: 2,
      end: 2,
      side: "deletions",
      commit: "abc1234def",
      text: "Why?",
    }),
    comment({ id: "d", path: "src/z", start: 1, text: "Gone" }),
  ];
  const message = commentsMessage("Please fix", comments, new Set(["d"]));
  expect(message.startsWith("Please fix\n\n<review-comments>\n")).toBe(true);
  expect(message).toContain(
    "1. src/a.ts:2 (commit abc1234, removed lines)\n```ts\na\n```\nWhy?",
  );
  expect(message).toContain("2. src/a.ts:9 (file)\n```ts\na\n```");
  // The fence is longer than any run of backticks in the quote.
  expect(message).toContain(
    "3. src/b.md:3-4 (uncommitted, staged)\n````md\nx ```y```\nz\n````\nFence this",
  );
  expect(message).toContain("4. src/z:1 (uncommitted, outdated)\n```\na\n```");
  expect(splitComments(message)).toEqual({
    before: "Please fix",
    comments: [
      {
        location: "src/a.ts:2",
        place: "commit abc1234, removed lines",
        quote: "a",
        note: "Why?",
      },
      { location: "src/a.ts:9", place: "file", quote: "a", note: "" },
      {
        location: "src/b.md:3-4",
        place: "uncommitted, staged",
        quote: "x ```y```\nz",
        note: "Fence this",
      },
      {
        location: "src/z:1",
        place: "uncommitted, outdated",
        quote: "a",
        note: "Gone",
      },
    ],
  });
  expect(splitComments("No comments here")).toBeNull();
  // A note with its own numbered list stays whole.
  const list = commentsMessage("", [
    comment({
      id: "e",
      text: "Two things:\n\n1. rename it (later)\n2. test it",
    }),
    comment({ id: "f", path: "src/b.ts", text: "Fine" }),
  ]);
  expect(splitComments(list)?.comments.map((c) => c.note)).toEqual([
    "Two things:\n\n1. rename it (later)\n2. test it",
    "Fine",
  ]);
  // A block that isn't what the composer writes shows as text.
  expect(
    splitComments(list.replace(/```\n\nFine|```\nFine/, "Fine")),
  ).toBeNull();
  expect(
    splitComments("Look\n\n<review-comments>\nhello\n</review-comments>"),
  ).toBeNull();
});

it("knows which comments a new worktree won't have", () => {
  const changes = [{ path: "src/a.ts" }];
  expect(onUncommitted([comment({})], [])).toBe(true);
  expect(onUncommitted([comment({ commit: "abc1234" })], changes)).toBe(false);
  expect(onUncommitted([comment({ view: "file" })], changes)).toBe(true);
  expect(
    onUncommitted([comment({ view: "file", path: "src/b.ts" })], changes),
  ).toBe(false);
});
