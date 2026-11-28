import { describe, expect, it } from "vitest";
import { fileReference, slashItems } from "./completions";

describe("completions", () => {
  it("lists prefix matches first and quotes paths with spaces", () => {
    const resources = {
      contextFiles: [],
      skills: [
        {
          name: "review-css",
          description: "",
          path: "",
          scope: "global" as const,
          modelInvocable: true,
        },
      ],
      templates: [
        { name: "refactor", description: "", scope: "project" as const },
      ],
      diagnostics: [],
    };
    expect(slashItems("re", resources, true).map((i) => i.name)).toEqual([
      "review",
      "refactor",
      "tree",
      "skill:review-css",
    ]);
    expect(slashItems("re", resources, false).map((i) => i.name)).toEqual([
      "refactor",
      "skill:review-css",
    ]);
    expect(fileReference({ kind: "file", path: "my notes.md" })).toBe(
      '@"my notes.md" ',
    );
    expect(fileReference({ kind: "directory", path: "src" })).toBe("@src/");
  });
});
