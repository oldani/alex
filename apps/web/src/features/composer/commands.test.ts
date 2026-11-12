import { describe, expect, it } from "vitest";
import type { ModelInfo } from "@plugins/providers/contract";
import type { ResourceSummary as Resources } from "@plugins/resources/contract";
import { matchModel, menuItems, resolveBuiltin } from "./commands";

const resources: Resources = {
  contextFiles: [],
  skills: [
    {
      name: "review",
      description: "Review code",
      path: "/s/review/SKILL.md",
      scope: "global",
      modelInvocable: false,
    },
  ],
  templates: [
    {
      name: "fix",
      description: "Fix it",
      argumentHint: "<issue>",
      scope: "project",
    },
    {
      name: "rename",
      description: "Shadowed by the built-in",
      scope: "global",
    },
  ],
  diagnostics: [],
};

describe("menuItems", () => {
  it("lists built-ins, templates, and skills, prefix matches first", () => {
    expect(menuItems("", resources, true).map((item) => item.name)).toEqual([
      "model",
      "thinking",
      "settle",
      "rename",
      "fix",
      "skill:review",
    ]);
    expect(menuItems("re", resources, true).map((item) => item.name)).toEqual([
      "rename",
      "skill:review",
    ]);
  });
  it("hides conversation commands in a draft", () => {
    expect(menuItems("se", resources, false).map((item) => item.name)).toEqual(
      [],
    );
  });
});

describe("resolveBuiltin", () => {
  it("resolves built-ins with their arguments", () => {
    expect(resolveBuiltin("/rename A title", true)).toEqual({
      name: "rename",
      args: "A title",
    });
  });
  it("leaves templates, skills, unknown commands, and text to the backend", () => {
    expect(resolveBuiltin("/fix 12", true)).toBeUndefined();
    expect(resolveBuiltin("/skill:review x", true)).toBeUndefined();
    expect(resolveBuiltin("/new", true)).toBeUndefined();
    expect(resolveBuiltin("/settle", false)).toBeUndefined();
    expect(resolveBuiltin("hello", true)).toBeUndefined();
  });
});

describe("matchModel", () => {
  const model = (id: string, name: string) =>
    ({ id, name, provider: "p" }) as ModelInfo;
  const models = [model("gpt-5", "GPT-5"), model("gpt-5-mini", "GPT-5 mini")];
  it("prefers exact matches, else a single partial match", () => {
    expect(matchModel(models, "gpt-5")?.id).toBe("gpt-5");
    expect(matchModel(models, "mini")?.id).toBe("gpt-5-mini");
    expect(matchModel(models, "gpt")).toBeUndefined();
  });
});
