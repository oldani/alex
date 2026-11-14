import { expect, it } from "vitest";
import { filePath, filesPath, parseFilesRoute } from "./routes";
it("encodes each file segment and decodes spaces and hashes", () => {
  expect(filePath("id", "src/a #.ts")).toBe("/c/id/files/src/a%20%23.ts");
  expect(parseFilesRoute(filePath("id", "src/a #.ts"))).toEqual({
    panel: true,
    tab: "changes",
    path: "src/a #.ts",
  });
});
it("parses panel tabs and ordinary chat routes", () => {
  expect(filesPath("id")).toBe("/c/id/files");
  expect(parseFilesRoute("/c/id")).toEqual({ panel: false });
  expect(parseFilesRoute("/c/id/files?tab=all")).toEqual({
    panel: true,
    tab: "all",
  });
  expect(parseFilesRoute("/c/id/files/a")).toEqual({
    panel: true,
    tab: "changes",
    path: "a",
  });
});
