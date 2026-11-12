import assert from "node:assert/strict";
import test from "node:test";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import {
  fauxProvider,
  fauxAssistantMessage,
} from "@earendil-works/pi-ai/providers/faux";
import { Harness, MemoryStorage } from "@earendil-works/pi-durable";
import { CodemodeSandbox } from "@earendil-works/pi-codemode";
import { createRegistry } from "@earendil-works/pi-durable";
import { createCodingTools } from "@earendil-works/pi-durable/tools";
import { createNodePhotonImages } from "@earendil-works/pi-durable/images/node";
import { createCodemodeExtension } from "@earendil-works/pi-durable/codemode";
import { createAlexCore } from "./prompt.ts";
import { createResourceLoader } from "./loader.ts";
import { NodeExecutionEnv } from "../../src/harness/execution-env.ts";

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
  const sandbox = new CodemodeSandbox();
  const registry = createRegistry();
  registry.install(
    createCodingTools({ images: await createNodePhotonImages() }),
  );
  registry.install(
    createAlexCore(
      createResourceLoader({ alexHome: "/nonexistent/alex-home" }),
    ),
  );
  registry.install(createCodemodeExtension({ sandbox }));
  const harness = await Harness.open(
    new MemoryStorage(),
    {
      models,
      registry,
      env: ({ cwd }) => new NodeExecutionEnv({ cwd: cwd ?? "/work/repo" }),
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
    const { codemode, ...sections } = system.sections ?? {};
    assert.match(codemode ?? "", /^<codemode>\n/);
    assert.match(codemode ?? "", /### `bash`/);
    assert.deepEqual(sections, {
      cwd: "<cwd>\n/work/repo\n</cwd>",
      preamble:
        "You are a coding assistant running inside Alex, a coding agent harness. Help users inspect files, run commands, and modify code.",
      tools:
        "<tools>\n- read: Read file contents\n- write: Create or overwrite files\n- edit: Make precise file edits with exact text replacement, including multiple disjoint edits in one call\n- bash: Execute bash commands (ls, grep, find, etc.)\n- codemode: Run JavaScript that calls other tools\n\nAdditional tools may be available.\n</tools>",
      rules:
        "<rules>\n- Use bash for file operations like ls, rg, find\n- Use read to examine files instead of cat or sed.\n- Use write only for new files or complete rewrites.\n- Use edit for targeted changes. Batch changes to one file in a single call.\n- Each edits[].oldText must exactly and uniquely match the original file. Keep matches short and non-overlapping; merge nearby changes without including large unchanged regions.\n- Use codemode to batch independent tool calls (Promise.allSettled), chain them, or filter large output, instead of many separate calls.\n- Be concise in your responses\n- Show file paths clearly when working with files\n</rules>",
    });
    const reader = registry
      .snapshot()
      .tools()
      .find((row) => row.tool.name === "read")?.tool;
    assert.ok(reader);
    await conversation.configure({ tools: [reader] }, BACKGROUND_CONTEXT);
    faux.appendResponses([fauxAssistantMessage("Read only")]);
    await (
      await conversation.submit(
        { type: "input", content: "one more" },
        BACKGROUND_CONTEXT,
      )
    ).wait(BACKGROUND_CONTEXT);
    const changed = (
      await conversation.entries({}, 20, undefined, BACKGROUND_CONTEXT)
    ).items
      .flatMap((entry) => entry.model ?? [])
      .find((message) => message.role === "system");
    assert.equal(changed?.role, "system");
    if (changed?.role === "system") {
      assert.equal(
        changed.sections?.tools,
        "<tools>\n- read: Read file contents\n\nAdditional tools may be available.\n</tools>",
      );
      assert.ok(!changed.sections?.rules?.includes("Use bash"));
    }
  } finally {
    await sandbox.close();
    await harness.close(BACKGROUND_CONTEXT);
  }
});
