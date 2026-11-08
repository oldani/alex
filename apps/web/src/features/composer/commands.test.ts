import { describe, expect, it } from "vitest";
import type { ModelInfo, Resources } from "@alex/protocol";
import { matchModel, menuItems, resolveCommand } from "./commands";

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
    { name: "new", description: "Shadowed by the built-in", scope: "global" },
  ],
  diagnostics: [],
};

describe("menuItems", () => {
  it("lists built-ins, templates, and skills, prefix matches first", () => {
    expect(menuItems("", resources, true).map((item) => item.name)).toEqual([
      "model",
      "thinking",
      "new",
      "settings",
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
    expect(menuItems("se", resources, false).map((item) => item.name)).toEqual([
      "settings",
    ]);
  });
});

describe("resolveCommand", () => {
  it("resolves built-ins with their arguments", () => {
    expect(resolveCommand("/rename A title", resources, true)).toEqual({
      kind: "builtin",
      name: "rename",
      args: "A title",
    });
  });
  it("expands known templates and skills on the backend", () => {
    expect(resolveCommand("/fix 12", resources, true)).toEqual({
      kind: "expand",
    });
    expect(resolveCommand("/skill:review x", resources, true)).toEqual({
      kind: "expand",
    });
    expect(resolveCommand("/fix", undefined, true)).toEqual({ kind: "expand" });
  });
  it("sends unknown commands and plain text as text", () => {
    expect(resolveCommand("/usr/bin is odd", resources, true)).toEqual({
      kind: "text",
    });
    expect(resolveCommand("/settle", resources, false)).toEqual({
      kind: "text",
    });
    expect(resolveCommand("hello", resources, true)).toEqual({ kind: "text" });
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
