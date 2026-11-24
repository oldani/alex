import { expect, it } from "vitest";
import { defaultBase, defaultTarget } from "./targets";

it("defaults to uncommitted changes, then the branch, then the latest commit", () => {
  const state = {
    changes: 0,
    worktree: false,
    branch: "main",
    base: "main",
    latest: "abc1234",
  };
  expect(defaultTarget({ ...state, changes: 2 })).toEqual({
    kind: "uncommitted",
  });
  expect(defaultTarget({ ...state, worktree: true, branch: "alex/x" })).toEqual(
    { kind: "branch", base: "main" },
  );
  expect(defaultTarget({ ...state, branch: "feature" })).toEqual({
    kind: "branch",
    base: "main",
  });
  expect(defaultTarget(state)).toEqual({ kind: "commit", ref: "abc1234" });
  expect(defaultTarget({ ...state, latest: undefined })).toBeUndefined();
});

it("compares against the worktree's base, else main or master", () => {
  expect(defaultBase("develop", ["main"])).toBe("develop");
  expect(defaultBase(undefined, ["feature", "master"])).toBe("master");
  expect(defaultBase(undefined, ["feature"])).toBeUndefined();
});
