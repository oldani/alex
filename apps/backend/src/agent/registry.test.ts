import assert from "node:assert/strict";
import test from "node:test";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import {
  fauxProvider,
  fauxAssistantMessage,
} from "@earendil-works/pi-ai/providers/faux";
import { Harness, MemoryStorage } from "@earendil-works/pi-durable";
import { createAlexRegistry } from "./registry.js";

test("Alex prompt is deterministic and follows the offered tools", async () => {
  const faux = fauxProvider();
  const models = createModels();
  models.setProvider(faux.provider);
  const prompts: unknown[] = [];
  faux.setResponses([
    async (context) => {
      prompts.push(
        context.messages.filter((message) => message.role === "system"),
      );
      return fauxAssistantMessage("Done");
    },
    async (context) => {
      prompts.push(
        context.messages.filter((message) => message.role === "system"),
      );
      return fauxAssistantMessage("Done again");
    },
  ]);
  const harness = await Harness.open(
    new MemoryStorage(),
    {
      models,
      registry: await createAlexRegistry(),
    },
    BACKGROUND_CONTEXT,
  );
  try {
    const conversation = await harness.createConversation(
      {
        ownership: { kind: "ownerless" },
        agent: {
          model: { provider: "faux", modelId: "faux-1" },
          cwd: "/work/repo",
        },
      },
      BACKGROUND_CONTEXT,
    );
    for (const content of ["hello", "again"])
      await (
        await conversation.submit(
          { type: "input", content },
          BACKGROUND_CONTEXT,
        )
      ).wait(BACKGROUND_CONTEXT);
    assert.deepEqual(prompts[0], prompts[1]);
    const page = await conversation.entries(
      { order: "ascending" },
      20,
      undefined,
      BACKGROUND_CONTEXT,
    );
    const system = page.items
      .flatMap((entry) => entry.model ?? [])
      .find((message) => message.role === "system");
    assert.equal(system?.role, "system");
    if (system?.role !== "system") return;
    assert.deepEqual(system.sections, {
      preamble:
        "You are a coding assistant running inside Alex, a coding agent harness. Help users inspect files, run commands, and modify code.",
      tools:
        "<tools>\n- read: Read file contents\n- write: Create or overwrite files\n- edit: Make precise file edits with exact text replacement, including multiple disjoint edits in one call\n- bash: Execute bash commands (ls, grep, find, etc.)\n\nAdditional tools may be available.\n</tools>",
      rules:
        "<rules>\n- Use bash for file operations like ls, rg, find\n- Use read to examine files instead of cat or sed.\n- Use write only for new files or complete rewrites.\n- Use edit for targeted changes. Batch changes to one file in a single call.\n- Each edits[].oldText must exactly and uniquely match the original file. Keep matches short and non-overlapping; merge nearby changes without including large unchanged regions.\n- Be concise in your responses\n- Show file paths clearly when working with files\n</rules>",
    });
  } finally {
    await harness.close(BACKGROUND_CONTEXT);
  }
});
