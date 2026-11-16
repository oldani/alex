import { expect, it } from "vitest";
import { changesPath, commitPath, filesPath, parsePanelRoute } from "./routes";
it("encodes each file segment and decodes spaces and hashes", () => {
  expect(filesPath("id", "src/a #.ts")).toBe("/c/id/files/src/a%20%23.ts");
  expect(parsePanelRoute(filesPath("id", "src/a #.ts"))).toEqual({
    panel: true,
    view: "files",
    path: "src/a #.ts",
  });
});
it("parses every panel route and ordinary chat routes", () => {
  expect(parsePanelRoute("/c/id")).toEqual({ panel: false });
  expect(parsePanelRoute(filesPath("id"))).toEqual({
    panel: true,
    view: "files",
  });
  expect(parsePanelRoute(changesPath("id"))).toEqual({
    panel: true,
    view: "changes",
  });
  expect(parsePanelRoute(changesPath("id", "a/b.ts"))).toEqual({
    panel: true,
    view: "changes",
    path: "a/b.ts",
  });
  expect(parsePanelRoute(commitPath("id", "abc1234"))).toEqual({
    panel: true,
    view: "commit",
    hash: "abc1234",
  });
  expect(parsePanelRoute(commitPath("id", "abc1234", "a.ts"))).toEqual({
    panel: true,
    view: "commit",
    hash: "abc1234",
    path: "a.ts",
  });
});
it("rejects a malformed commit hash", () => {
  expect(parsePanelRoute("/c/id/commits/HEAD")).toEqual({ panel: false });
  expect(parsePanelRoute("/c/id/commits")).toEqual({ panel: false });
});
