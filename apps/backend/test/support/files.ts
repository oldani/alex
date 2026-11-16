import type test from "node:test";
import { workerFixture } from "#support/workers.ts";
import { ctx } from "#support/chord.ts";
import { Projects } from "#plugins/projects/contract.ts";
import { ConversationFiles } from "#plugins/files/contract.ts";

/** A conversation in `path` whose agent runs `command` once (or just answers), and its files. */
export async function conversation(
  t: test.TestContext,
  path: string,
  command: string | undefined,
  watch = false,
) {
  const responses = command
    ? `[fauxAssistantMessage(fauxToolCall("bash",{command:${JSON.stringify(command)}}),{stopReason:"toolUse"}),fauxAssistantMessage("Done"),fauxAssistantMessage("Title")]`
    : '[fauxAssistantMessage("Hello"),fauxAssistantMessage("Title")]';
  const f = await workerFixture({ tokensPerSecond: 1000, responses });
  t.after(() => f.close());
  const projects = await f.client.get(Projects, {}, ctx);
  if (projects.variant !== "owner") throw new Error("Owner required");
  const project = await projects.add({ path }, ctx);
  const { conversationId } = await f.create("Work", { projectId: project.id });
  const files = await f.client.get(
    ConversationFiles,
    { conversation: conversationId, watch },
    ctx,
  );
  if (files.variant !== "owner") throw new Error("Owner required");
  return files;
}
