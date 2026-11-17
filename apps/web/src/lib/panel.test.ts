import { expect, it } from "vitest";
import { parentOf, readPanel } from "@/lib/panel";
it("reads only valid panels from history state", () => {
  expect(readPanel({ view: "files", path: "src/a #.ts" })).toEqual({
    view: "files",
    path: "src/a #.ts",
  });
  expect(readPanel({ view: "commit", hash: "abc1234" })).toEqual({
    view: "commit",
    hash: "abc1234",
  });
  expect(readPanel({ view: "commit", hash: "HEAD" })).toBeNull();
  expect(readPanel({ view: "files", path: "" })).toBeNull();
  expect(readPanel({ view: "tab" })).toBeNull();
  expect(readPanel("files")).toBeNull();
});
it("goes up one level", () => {
  expect(parentOf({ view: "files", path: "a" })).toEqual({ view: "files" });
  expect(parentOf({ view: "changes" })).toBeNull();
  expect(parentOf({ view: "commit", hash: "abc1234", path: "a" })).toEqual({
    view: "commit",
    hash: "abc1234",
  });
  expect(parentOf({ view: "commit", hash: "abc1234" })).toEqual({
    view: "changes",
  });
});
it("reads artifact views, and goes up from full screen to the panel to the list", () => {
  expect(readPanel({ view: "artifacts" })).toEqual({ view: "artifacts" });
  expect(
    readPanel({ view: "artifact", id: "chart-2", version: 3, full: true }),
  ).toEqual({ view: "artifact", id: "chart-2", version: 3, full: true });
  expect(readPanel({ view: "artifact", id: "chart", full: false })).toEqual({
    view: "artifact",
    id: "chart",
  });
  expect(readPanel({ view: "artifact", id: "Bad Id" })).toBeNull();
  expect(readPanel({ view: "artifact", id: "a", version: 0 })).toBeNull();
  expect(
    parentOf({ view: "artifact", id: "a", version: 2, full: true }),
  ).toEqual({ view: "artifact", id: "a", version: 2 });
  expect(parentOf({ view: "artifact", id: "a" })).toEqual({
    view: "artifacts",
  });
  expect(parentOf({ view: "artifacts" })).toBeNull();
});
