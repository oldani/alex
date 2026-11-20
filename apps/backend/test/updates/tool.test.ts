import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { EntryRecord } from "@earendil-works/pi-durable";
import { workerFixture } from "#support/workers.ts";
import { writeUntilMarked } from "#support/updates.ts";
import { ctx, temporaryHome } from "#support/chord.ts";
import { until } from "#src/app/v1/index.ts";
import type { UpdateCommands } from "#src/hosts/updates.ts";
import { Projects } from "#plugins/projects/contract.ts";

const passing: UpdateCommands = {
  typecheck: async () => ({ ok: true, output: "" }),
  buildWeb: async () => ({ ok: true, output: "" }),
};
const applyCall =
  'fauxAssistantMessage(fauxToolCall("apply_changes",{}),{stopReason:"toolUse"})';
const answer = (text: string) =>
  `fauxAssistantMessage(${JSON.stringify(text)})`;
type Fixture = Awaited<ReturnType<typeof workerFixture>>;

/** The original branch's entries once it answered `done`. */
async function entries(f: Fixture, id: string, done: string) {
  const transcript = await f.transcript(id);
  await until(
    transcript.view,
    (v) =>
      v.entries.some((e) =>
        e.model?.some(
          (m) =>
            m.role === "assistant" &&
            m.content.some((p) => p.type === "text" && p.text === done),
        ),
      ),
    ctx,
  );
  return (await transcript.entries({ order: "ascending", limit: 200 }, ctx))
    .items as EntryRecord[];
}
const toolTexts = (items: EntryRecord[]) =>
  items.flatMap((e) =>
    (e.model ?? []).flatMap((m) =>
      m.role === "toolResult"
        ? [m.content.map((p) => ("text" in p ? String(p.text) : "")).join("")]
        : [],
    ),
  );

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

test("the agent applies a plugin edit with apply_changes", {
  timeout: 30000,
}, async (t) => {
  const { f, projectId } = await checkoutFixture(t, {
    tokensPerSecond: 100000,
    responses: `[${applyCall},${answer("Done")},${answer("Title")}]`,
  });
  const path = join(f.root, "titles/titles.ts");
  const code = await readFile(path, "utf8");
  await writeUntilMarked(
    path,
    () => code.replace("doc.title = title;", "doc.title = title.trim();"),
    () => f.server.plugins.state.value.dirty.includes("@alex/titles"),
  );
  const { conversationId: id } = await f.create("Apply it", { projectId });
  assert.deepEqual(toolTexts(await entries(f, id, "Done")), [
    "@alex/titles: applied",
  ]);
});

test("only conversations in the checkout get apply_changes and its section", {
  timeout: 30000,
}, async (t) => {
  const { f, projectId } = await checkoutFixture(t, {
    tokensPerSecond: 100000,
    responses: `[${answer("One")},${answer("Title")}]`,
  });
  // Each worker has its own faux provider, which answers "One" first.
  const sections = async (id: string) =>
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

test("a base change restarts Alex, and the conversation continues on the new server", {
  timeout: 60000,
}, async (t) => {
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
    () => f.server.plugins.state.value.base,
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
  const texts = toolTexts(await entries(f, id, "Done after the restart"));
  assert.match(
    texts[0] ?? "",
    /^Restart requested\. This conversation continues on the new server once it is ready\.$/,
  );
});
