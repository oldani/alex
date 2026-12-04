import type { ResourceSummary } from "@plugins/resources/contract";
import { render, screen } from "@solidjs/testing-library";
import { createAgent } from "@ui-sdk/solid/agent";
import { expect, it } from "vitest";
import { AppStateContext, type AppState } from "@/state/app-state";
import {
  ConversationContext,
  type ConversationState,
} from "@/state/conversation";
import { LoadedResources } from "./loaded-resources";

it("reveals what loaded skills and prompts do when the summary is opened", async () => {
  const resources: ResourceSummary = {
    contextFiles: [],
    skills: [
      {
        name: "review",
        description: "Review changes for regressions.",
        path: "/project/.agents/skills/review/SKILL.md",
        scope: "project",
        modelInvocable: true,
      },
    ],
    templates: [
      {
        name: "explain",
        description: "Explain how a file works.",
        argumentHint: "<file>",
        scope: "project",
      },
    ],
    diagnostics: [],
  };
  const list: AppState["data"]["resources"]["list"] = async () => resources;
  const state = { data: { resources: { list } } } as unknown as AppState;
  const conversation = { id: "c1" } as ConversationState;
  render(() => (
    <AppStateContext value={state}>
      <ConversationContext value={conversation}>
        <LoadedResources />
      </ConversationContext>
    </AppStateContext>
  ));

  const label = "Loaded 1 skill · 1 prompt";
  await screen.findByRole("button", { name: label });
  const agent = createAgent();
  const result = await agent.act({
    steps: [{ ref: label, action: "setOpen", args: [true] }],
  });
  expect(result.ok, result.error?.message).toBe(true);
  expect(await screen.findByText("/skill:review")).toBeVisible();
  expect(screen.getByText("Review changes for regressions.")).toBeVisible();
  expect(screen.getByText("/explain <file>")).toBeVisible();
  expect(screen.getByText("Explain how a file works.")).toBeVisible();
});
