import { expect, it } from "vitest";
import { filePath, filesPath, parseFilesRoute } from "./routes";
it("encodes each file segment and decodes spaces and hashes", () => {
  expect(filePath("id", "src/a #.ts", 12)).toBe(
    "/c/id/files/src/a%20%23.ts?line=12",
  );
  expect(parseFilesRoute(filePath("id", "src/a #.ts", 12))).toEqual({
    panel: true,
    tab: "changes",
    view: { kind: "conversation" },
    path: "src/a #.ts",
    line: 12,
  });
});
it("parses panel tabs, views, and ordinary chat routes", () => {
  expect(filesPath("id")).toBe("/c/id/files");
  expect(parseFilesRoute("/c/id")).toEqual({ panel: false });
  expect(parseFilesRoute("/c/id/files?tab=all")).toEqual({
    panel: true,
    tab: "all",
    view: { kind: "conversation" },
  });
  expect(parseFilesRoute("/c/id/files?view=turn&turn=123")).toEqual({
    panel: true,
    tab: "changes",
    view: { kind: "turn", turn: "123" },
  });
  expect(parseFilesRoute("/c/id/files/a?view=turn&turn=bad&line=-1")).toEqual({
    panel: true,
    tab: "changes",
    path: "a",
    view: { kind: "conversation" },
  });
});
