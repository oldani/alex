import assert from "node:assert/strict";
import test from "node:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { workerFixture } from "#support/workers.ts";
import { writeUntilMarked } from "#support/updates.ts";
import { ctx, temporaryHome } from "#support/chord.ts";
import { expectVariant, until } from "#src/app/v1/index.ts";
import { Updates } from "#src/app/v1/server.ts";
import type { UpdateCommands } from "#src/hosts/updates.ts";
import { Developer } from "#plugins/developer/contract.ts";

const passing: UpdateCommands = {
  typecheck: async () => ({ ok: true, output: "" }),
  buildWeb: async () => ({ ok: true, output: "" }),
};
type Fixture = Awaited<ReturnType<typeof workerFixture>>;

async function updatesOf(f: Fixture) {
  const registry = await f.server.host.registry(Updates, ctx);
  const updates = registry.value.get("default");
  assert.ok(updates);
  return updates;
}
/** Replaces `from` with `to` in a copied plugin's file, until the watcher marks the plugin. */
async function change(f: Fixture, file: string, from: string, to: string) {
  const path = join(f.root, file);
  const code = await readFile(path, "utf8");
  assert.ok(code.includes(from), `${file} has ${from}`);
  const plugin = `@alex/${file.split("/")[0]}`;
  await writeUntilMarked(
    path,
    () => code.replace(from, to),
    () => f.server.plugins.state.value.dirty.includes(plugin),
  );
}
/** Changes base code until the watcher marks it. */
const changeBase = (f: Fixture, path: string) =>
  writeUntilMarked(
    path,
    (attempt) => `export const version = ${attempt + 2};\n`,
    () => f.server.plugins.state.value.base,
  );
/** A stand-in for base code, so a test never writes to the real `src/`. */
async function baseFile(t: { after(fn: () => unknown): void }) {
  const temp = await temporaryHome();
  t.after(() => temp.close());
  const path = join(temp.home, "base.ts");
  await writeFile(path, "export const version = 1;\n");
  return path;
}

test("nothing changed: current; a failed typecheck applies nothing", {
  timeout: 30000,
}, async (t) => {
  let typecheck = { ok: true, output: "" };
  const f = await workerFixture({
    updates: { commands: { ...passing, typecheck: async () => typecheck } },
  });
  t.after(() => f.close());
  const updates = await updatesOf(f);
  const current = await updates.apply(ctx);
  assert.equal(current.kind, "current");
  typecheck = { ok: false, output: "src/a.ts(1,1): error TS2322" };
  await change(f, "titles/titles.ts", "doc.title = title;", "doc.title = 1;");
  assert.deepEqual(await updates.apply(ctx), {
    kind: "refused",
    check: "typecheck",
    output: "src/a.ts(1,1): error TS2322",
  });
  assert.ok(f.server.plugins.state.value.dirty.includes("@alex/titles"));
});

test("plugin edits go live on the server and in running workers", {
  timeout: 30000,
}, async (t) => {
  const f = await workerFixture({ updates: { commands: passing } });
  t.after(() => f.close());
  const { chat } = await f.create("Title this");
  const developer = expectVariant(
    await f.client.get(Developer, {}, ctx),
    "owner",
  );
  await change(
    f,
    "titles/titles.ts",
    "doc.title = title;",
    'doc.title = "Reloaded title";',
  );
  await change(
    f,
    "developer/server.ts",
    "() => updates().webBuild(),",
    '() => "edited",',
  );
  const result = await (await updatesOf(f)).apply(ctx);
  assert.equal(result.kind, "applied");
  if (result.kind !== "applied") return;
  assert.deepEqual(
    [...result.plugins].sort((a, b) => a.plugin.localeCompare(b.plugin)),
    [
      { plugin: "@alex/developer", outcome: "applied" },
      { plugin: "@alex/titles", outcome: "applied" },
    ],
  );
  assert.equal(result.restarting, false);
  assert.equal(result.webSkipped, true);
  await until(chat.meta, (v) => v.title === "Reloaded title", ctx);
  await until(developer.webBuild, (v) => v === "edited", ctx);
  assert.deepEqual(f.server.plugins.state.value.dirty, []);
});

test("a plugin that fails to build is reported, and nothing is rolled out", {
  timeout: 30000,
}, async (t) => {
  const f = await workerFixture({ updates: { commands: passing } });
  t.after(() => f.close());
  await change(f, "titles/titles.ts", "doc.title = title;", "doc.title = (;");
  const result = await (await updatesOf(f)).apply(ctx);
  assert.equal(result.kind, "applied");
  if (result.kind !== "applied") return;
  assert.equal(result.plugins.length, 1);
  const [outcome] = result.plugins;
  assert.equal(outcome?.plugin, "@alex/titles");
  assert.equal(outcome?.outcome, "failed");
  assert.match(outcome?.errors?.join("\n") ?? "", /titles\.ts:\d+:\d+/);
  assert.ok(f.server.plugins.state.value.dirty.includes("@alex/titles"));
});

test("base changes restart through the supervisor, with the running conversations", {
  timeout: 30000,
}, async (t) => {
  const restarts: (readonly string[])[] = [];
  const base = await baseFile(t);
  const f = await workerFixture({
    tokensPerSecond: 1,
    base: [base],
    updates: { commands: passing },
    supervisor: { restart: (resume) => restarts.push(resume) },
  });
  t.after(() => f.close());
  const { conversationId: id } = await f.create();
  await until(
    f.server.workers.workers.state,
    (s) => s[`conversation|${id}`]?.status === "running",
    ctx,
  );
  await changeBase(f, base);
  const result = await (await updatesOf(f)).apply(ctx);
  assert.deepEqual(result, {
    kind: "applied",
    web: false,
    webSkipped: true,
    plugins: [],
    restarting: true,
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(restarts, [[id]]);
});

test("base changes without a supervisor are refused", {
  timeout: 30000,
}, async (t) => {
  const base = await baseFile(t);
  const f = await workerFixture({
    base: [base],
    updates: { commands: passing },
  });
  t.after(() => f.close());
  await changeBase(f, base);
  await assert.rejects((await updatesOf(f)).apply(ctx), {
    code: "restart_unavailable",
  });
});
