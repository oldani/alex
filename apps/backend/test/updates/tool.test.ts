import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { workerFixture } from "#support/workers.ts";
import {
  answer,
  applyCall,
  entries,
  toolTexts,
  writeUntilMarked,
} from "#support/updates.ts";
import { ctx, temporaryHome } from "#support/chord.ts";
import { until, type ConversationId } from "#src/app/v1/index.ts";
import type { UpdateCommands } from "#src/hosts/updates.ts";
import { Projects } from "#plugins/projects/contract.ts";

const passing: UpdateCommands = {
  typecheck: async () => ({ ok: true, output: "" }),
  buildWeb: async () => ({ ok: true, output: "" }),
};
/** A fixture whose Alex checkout is a temporary folder, with a project inside it. */
async function checkoutFixture(
  t: { after(fn: () => unknown): void },
  options: Parameters<typeof workerFixture>[0] = {},
) {
  const checkout = await temporaryHome();
  t.after(() => checkout.close());
  const f = await workerFixture({
    ...options,
    updates: { commands: passing, checkout: checkout.home },
  });
  t.after(() => f.close());
  const folder = join(checkout.home, "apps");
  await mkdir(folder);
  const projects = await f.client.get(Projects, {}, ctx);
  const project = await projects.add({ path: folder }, ctx);
  return { f, projectId: project.id };
}

test("only conversations in the checkout get apply_changes and its section", async (t) => {
  const { f, projectId } = await checkoutFixture(t, {
    tokensPerSecond: 100000,
    responses: `[${answer("One")},${answer("Title")}]`,
  });
  // Each worker has its own faux provider, which answers "One" first.
  const sections = async (id: ConversationId) =>
    (await entries(f, id, "One"))
      .flatMap((e) => e.model ?? [])
      .find((m) => m.role === "system");
  const inside = await f.create("In the checkout", { projectId });
  const system = await sections(inside.conversationId);
  assert.equal(system?.role, "system");
  if (system?.role !== "system") return;
  assert.match(system.sections?.alex_development ?? "", /call apply_changes/);
  assert.match(system.sections?.tools ?? "", /- apply_changes:/);
  const scratch = await f.create("Somewhere else");
  const other = await sections(scratch.conversationId);
  assert.equal(other?.role, "system");
  if (other?.role !== "system") return;
  assert.equal(other.sections?.alex_development, undefined);
  assert.doesNotMatch(JSON.stringify(other.sections), /apply_changes/);
});

test("a base change restarts Alex, and the conversation continues on the new server", async (t) => {
  const temp = await temporaryHome();
  t.after(() => temp.close());
  const base = join(temp.home, "base.ts");
  await writeFile(base, "export const version = 1;\n");
  let restart: (resume: readonly string[]) => void = () => {};
  const restarted = new Promise<readonly string[]>((resolve) => {
    restart = resolve;
  });
  const { f, projectId } = await checkoutFixture(t, {
    idleMs: 300,
    gated: [2],
    responses: `[${applyCall},${answer("Done after the restart")},${answer("Title")}]`,
    base: [base],
    supervisor: { restart: (resume) => restart(resume) },
  });
  await writeUntilMarked(
    base,
    (attempt) => `export const version = ${attempt + 2};\n`,
    () => f.server.plugins.state.value.base.length > 0,
  );
  const { conversationId: id, transcript } = await f.create("Apply it", {
    projectId,
  });
  const resume = await restarted;
  assert.deepEqual(resume, [id]);
  // Let the tool's RPC reply reach Durable before closing the old host.
  await until(
    transcript.view,
    (view) =>
      view.entries.some((entry) =>
        entry.model?.some(
          (message) =>
            message.role === "toolResult" &&
            message.content.some(
              (part) =>
                part.type === "text" &&
                part.text.startsWith("Restart requested."),
            ),
        ),
      ),
    ctx,
  );
  await f.restart(resume);
  // Nothing holds the conversation: its woken worker stops once the run is done.
  const key = `conversation|${id}`;
  const states = f.server.workers.workers.state;
  await until(states, (s) => s[key]?.status === "running", ctx);
  await f.release(2);
  await until(states, (s) => s[key] === undefined, ctx);
  const history = await entries(f, id, "Done after the restart");
  const answers = history.flatMap((entry) =>
    (entry.model ?? []).flatMap((message) =>
      message.role === "assistant" && message.stopReason === "stop"
        ? message.content.flatMap((part) =>
            part.type === "text" ? [part.text] : [],
          )
        : [],
    ),
  );
  assert.deepEqual(answers, ["Done after the restart"]);
  const texts = toolTexts(history);
  assert.match(
    texts[0] ?? "",
    /^Restart requested\. This conversation continues on the new server once it is ready\.$/,
  );
});
