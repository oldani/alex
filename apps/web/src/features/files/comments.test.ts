import { expect, it } from "vitest";
import { anchor } from "./comments";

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
