import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { workerFixture } from "#support/workers.ts";
import { writeUntilMarked } from "#support/updates.ts";
import { ctx, temporaryHome } from "#support/chord.ts";
import { expectVariant, until } from "#src/app/v1/index.ts";
import { Updates } from "#src/app/v1/server.ts";
import type { CommandResult, UpdateCommands } from "#src/hosts/updates.ts";
import { Projects } from "#plugins/projects/contract.ts";
import { Developer } from "#plugins/developer/contract.ts";

type After = { after(fn: () => unknown): void };
/** A built page that loads `/assets/<name>.js`. */
const page = (name: string) =>
  `<script>window.theme=true</script><script type="module" crossorigin src="/assets/${name}.js"></script>`;
const ok: CommandResult = { ok: true, output: "" };
const passing: UpdateCommands = {
  typecheck: async () => ok,
  buildWeb: async () => ok,
};

/** A fixture whose checkout is a temporary folder, so web changes come only from the test. */
async function fixture(
  t: After,
  options: Parameters<typeof workerFixture>[0] & {
    commands?: UpdateCommands;
  } = {},
) {
  const checkout = await temporaryHome();
  t.after(() => checkout.close());
  const { commands = passing, ...rest } = options;
  const f = await workerFixture({
    ...rest,
    updates: { commands, checkout: checkout.home },
  });
  t.after(() => f.close());
  const registry = await f.server.host.registry(Updates, ctx);
  const updates = registry.value.get("default");
  assert.ok(updates);
  return { f, updates, checkout: checkout.home };
}
type Fixture = Awaited<ReturnType<typeof fixture>>["f"];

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
/** A stand-in for base code, so a test never writes to the real `src/`. */
async function baseFile(t: After) {
  const temp = await temporaryHome();
  t.after(() => temp.close());
  const path = join(temp.home, "base.ts");
  await writeFile(path, "export const version = 1;\n");
  return path;
}
/** Changes base code until the watcher marks it. */
const changeBase = (f: Fixture, path: string) =>
  writeUntilMarked(
    path,
    (attempt) => `export const version = ${attempt + 2};\n`,
    () => f.server.plugins.state.value.base,
  );

test("nothing changed: current; a failed typecheck applies nothing", {
  timeout: 30000,
}, async (t) => {
  let typecheck: CommandResult = ok;
  const { f, updates } = await fixture(t, {
    commands: { ...passing, typecheck: async () => typecheck },
  });
  assert.equal((await updates.apply(ctx)).kind, "current");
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
  const { f, updates } = await fixture(t, { gated: [1] });
  const { conversationId: id, chat, transcript } = await f.create("Title this");
  await until(transcript.view, (view) => !!view.docs["pi.live"]?.run, ctx);
  await until(
    f.server.workers.workers.state,
    (state) => state[`conversation|${id}`]?.status === "running",
    ctx,
  );
  await change(
    f,
    "titles/titles.ts",
    "doc.title = title;",
    'doc.title = "Reloaded title";',
  );
  await change(
    f,
    "projects/server.ts",
    '"Choose an existing folder"',
    '"Pick an existing folder"',
  );
  const result = await updates.apply(ctx);
  assert.equal(result.kind, "applied");
  if (result.kind !== "applied") return;
  assert.deepEqual(
    [...result.plugins].sort((a, b) => a.plugin.localeCompare(b.plugin)),
    [
      { plugin: "@alex/projects", outcome: "applied" },
      { plugin: "@alex/titles", outcome: "applied" },
    ],
  );
  assert.equal(result.restartRequested, false);
  await f.release();
  await until(chat.meta, (v) => v.title === "Reloaded title", ctx);
  const projects = await f.client.get(Projects, {}, ctx);
  await assert.rejects(
    projects.add({ path: join(f.home, "missing") }, ctx),
    /Pick an existing folder/,
  );
  assert.deepEqual(f.server.plugins.state.value.dirty, []);
});

test("a plugin that fails to build refuses the apply before any check runs", {
  timeout: 30000,
}, async (t) => {
  let typechecks = 0;
  const { f, updates } = await fixture(t, {
    commands: {
      ...passing,
      typecheck: async () => {
        typechecks++;
        return ok;
      },
    },
  });
  await change(f, "titles/titles.ts", "doc.title = title;", "doc.title = (;");
  const result = await updates.apply(ctx);
  assert.equal(result.kind, "refused");
  if (result.kind !== "refused" || result.check !== "plugins") return;
  assert.equal(result.plugins.length, 1);
  const [outcome] = result.plugins;
  assert.equal(outcome?.plugin, "@alex/titles");
  assert.equal(outcome?.outcome, "failed");
  assert.match(outcome?.errors?.join("\n") ?? "", /titles\.ts:\d+:\d+/);
  assert.equal(typechecks, 0);
  assert.ok(f.server.plugins.state.value.dirty.includes("@alex/titles"));
});

test("a removed plugin stays pending after a refused apply", {
  timeout: 30000,
}, async (t) => {
  let typecheck: CommandResult = { ok: false, output: "error" };
  const { f, updates } = await fixture(t, {
    commands: { ...passing, typecheck: async () => typecheck },
  });
  // A marked edit first, so the watcher is surely watching when the folder goes.
  await change(f, "status/worker.ts", "export default", "\nexport default");
  await rm(join(f.root, "titles"), { recursive: true });
  await until(f.server.plugins.state, (s) => s.set, ctx);
  assert.equal((await updates.apply(ctx)).kind, "refused");
  typecheck = ok;
  const result = await updates.apply(ctx);
  assert.equal(result.kind, "applied");
  if (result.kind !== "applied") return;
  assert.deepEqual(
    [...result.plugins].sort((a, b) => a.plugin.localeCompare(b.plugin)),
    [
      { plugin: "@alex/status", outcome: "applied" },
      { plugin: "@alex/titles", outcome: "removed" },
    ],
  );
  assert.equal((await updates.apply(ctx)).kind, "current");
});

test("web builds are staged; a failed one changes nothing served", {
  timeout: 30000,
}, async (t) => {
  let build: "fail" | "pass" = "fail";
  const { f, updates, checkout } = await fixture(t, {
    commands: {
      ...passing,
      async buildWeb(outDir) {
        await mkdir(join(outDir, "assets"), { recursive: true });
        await writeFile(join(outDir, "assets/new.js"), "new");
        if (build === "fail") return { ok: false, output: "vite failed" };
        await writeFile(join(outDir, "index.html"), page("new"));
        return ok;
      },
    },
  });
  const dist = join(f.home, "dist");
  await mkdir(join(dist, "assets"), { recursive: true });
  await writeFile(join(dist, "index.html"), page("old"));
  await writeFile(join(dist, "assets/old.js"), "old");
  await writeFile(join(dist, "assets/ancient.js"), "ancient");
  const longAgo = new Date(Date.now() - 8 * 24 * 60 * 60_000);
  await utimes(join(dist, "assets/ancient.js"), longAgo, longAgo);
  // Open pages learn of the new build, and reload onto it.
  const developer = expectVariant(
    await f.client.get(Developer, {}, ctx),
    "owner",
  );
  // The server started before this test wrote its build.
  assert.equal(developer.webBuild.value, null);
  const exists = (file: string) =>
    stat(join(dist, file)).then(
      () => true,
      () => false,
    );

  await mkdir(join(checkout, "apps/web/src"), { recursive: true });
  await writeFile(join(checkout, "apps/web/src/main.tsx"), "changed");
  assert.deepEqual(await updates.apply(ctx), {
    kind: "refused",
    check: "web",
    output: "vite failed",
  });
  assert.equal(await readFile(join(dist, "index.html"), "utf8"), page("old"));
  assert.equal(await exists("assets/new.js"), false);
  assert.equal(await exists("assets/ancient.js"), true);

  build = "pass";
  assert.deepEqual(await updates.apply(ctx), {
    kind: "applied",
    web: true,
    plugins: [],
    restartRequested: false,
  });
  assert.equal(await readFile(join(dist, "index.html"), "utf8"), page("new"));
  await until(developer.webBuild, (v) => v === "/assets/new.js", ctx);
  assert.equal(await exists("assets/new.js"), true);
  // Open tabs may still load the earlier build's chunks; only long-unused ones go.
  assert.equal(await exists("assets/old.js"), true);
  assert.equal(await exists("assets/ancient.js"), false);
  assert.equal((await updates.apply(ctx)).kind, "current");
});

test("base changes restart through the supervisor, with the running conversations", {
  timeout: 30000,
}, async (t) => {
  const restarts: (readonly string[])[] = [];
  const base = await baseFile(t);
  const { f, updates } = await fixture(t, {
    gated: true,
    base: [base],
    supervisor: { restart: (resume) => restarts.push(resume) },
  });
  const { conversationId: id } = await f.create();
  await until(
    f.server.workers.workers.state,
    (s) => s[`conversation|${id}`]?.status === "running",
    ctx,
  );
  await changeBase(f, base);
  assert.deepEqual(await updates.apply(ctx), {
    kind: "applied",
    web: false,
    plugins: [],
    restartRequested: true,
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(restarts, [[id]]);
});

test("base changes without a supervisor are refused before any check runs", {
  timeout: 30000,
}, async (t) => {
  let typechecks = 0;
  const base = await baseFile(t);
  const { f, updates } = await fixture(t, {
    base: [base],
    commands: {
      ...passing,
      typecheck: async () => {
        typechecks++;
        return ok;
      },
    },
  });
  await changeBase(f, base);
  assert.deepEqual(await updates.apply(ctx), {
    kind: "refused",
    check: "supervisor",
  });
  assert.equal(typechecks, 0);
});
