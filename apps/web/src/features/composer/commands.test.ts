import { describe, expect, it } from "vitest";
import type { ResourceSummary as Resources } from "@plugins/resources/contract";
import { menuItems } from "./commands";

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
    { name: "rename", description: "A template", scope: "global" },
  ],
  diagnostics: [],
};

describe("menuItems", () => {
  it("lists templates, then skills, prefix matches first", () => {
    const none = { conversation: false };
    expect(menuItems("", resources, none).map((item) => item.name)).toEqual([
      "fix",
      "rename",
      "skill:review",
    ]);
    expect(menuItems("re", resources, none).map((item) => item.name)).toEqual([
      "rename",
      "skill:review",
    ]);
  });
  it("lists Alex's commands first, only in a conversation", () => {
    const names = (query: string) =>
      menuItems(query, resources, { conversation: true }).map(
        (item) => `${item.kind}:${item.name}`,
      );
    expect(names("")).toEqual([
      "command:tree",
      "command:review",
      "template:fix",
      "template:rename",
      "skill:skill:review",
    ]);
    expect(names("tr")).toEqual(["command:tree"]);
    // A prefix match comes before the skill whose name only contains it.
    expect(names("rev")).toEqual(["command:review", "skill:skill:review"]);
  });
});
