import { describe, expect, it } from "vitest";
import { prunable } from "./build-record.ts";

describe("build record pruning", () => {
  it("keeps this build's and the previous build's assets, and deletes older ones", () => {
    expect(
      prunable(
        [
          "assets/new.js",
          "assets/shared.css",
          "assets/old.js",
          "assets/older.js",
        ],
        {
          files: ["assets/new.js", "assets/shared.css"],
          previous: ["assets/old.js", "assets/shared.css"],
        },
      ),
    ).toEqual(["assets/older.js"]);
  });

  it("deletes nothing the first build didn't write when there is no previous build", () => {
    expect(
      prunable(["assets/a.js"], { files: ["assets/a.js"], previous: [] }),
    ).toEqual([]);
  });
});
