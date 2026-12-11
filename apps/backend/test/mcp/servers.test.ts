import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { PluginError, until } from "@alex/app/v1";
import type { Instance } from "#plugins/mcp/contract.ts";
import { ctx, asConversationId } from "#support/chord.ts";
import { fixtureEntry, mcpFixture } from "#support/mcp.ts";

const text = (result: { content?: unknown }) => JSON.stringify(result.content);
const connected = (instances: readonly Instance[], server: string) =>
  instances.some(
    (i) => i.server === server && i.status === "connected" && i.tools.length,
  );

test("owner servers run per conversation or shared, and workers call them through their lease", async (t) => {
  const f = await mcpFixture();
  const folder = await realpath(await mkdtemp(join(tmpdir(), "alex-mcp-")));
  t.after(async () => {
    await f.close();
    await rm(folder, { recursive: true, force: true });
  });
  const { owner } = f;

  // Import from another client's configuration: invalid entries are skipped with their reason.
  const imported = await owner.importJson(
    {
      text: JSON.stringify({
        mcpServers: {
          fixture: fixtureEntry({ MCP_FIXTURE_SECRET: "s3cret" }),
          everyone: { ...fixtureEntry(), shared: true },
          legacy: { type: "sse", url: "https://example.com/sse" },
        },
      }),
    },
    ctx,
  );
  assert.deepEqual(imported.added, ["fixture", "everyone"]);
  assert.deepEqual(
    imported.skipped.map((s) => s.name),
    ["legacy"],
  );
  // The owner sees the variable's key, never its value.
  const shown = await until(owner.servers, (s) => s.length === 2, ctx);
  assert.doesNotMatch(JSON.stringify(shown), /s3cret/);
  assert.deepEqual(
    shown.find((s) => s.name === "fixture")?.config.kind === "stdio" &&
      shown.find((s) => s.name === "fixture")?.config,
    {
      kind: "stdio",
      command: process.execPath,
      args: fixtureEntry().args,
      env: [{ key: "MCP_FIXTURE_SECRET", set: true }],
      cwd: null,
      shared: false,
      timeoutSeconds: null,
      description: null,
    },
  );
  // An edit that renames the server and keeps the secret (value null) and adds a variable.
  await owner.upsert(
    {
      previous: "fixture",
      name: "tools",
      enabled: true,
      config: {
        kind: "stdio",
        command: process.execPath,
        args: fixtureEntry().args,
        env: [
          { key: "MCP_FIXTURE_SECRET", value: null },
          { key: "MCP_FIXTURE_MORE", value: "more" },
        ],
        cwd: null,
        shared: false,
        timeoutSeconds: null,
        description: "Test tools",
      },
    },
    ctx,
  );
  await assert.rejects(
    owner.upsert(
      {
        previous: null,
        name: "everyone",
        enabled: true,
        config: {
          kind: "stdio",
          command: "x",
          args: [],
          env: [],
          cwd: null,
          shared: false,
          timeoutSeconds: null,
          description: null,
        },
      },
      ctx,
    ),
    /already exists/,
  );

  // The shared server runs before any conversation; each conversation gets its own "tools" process in its folder.
  await until(owner.instances, (i) => connected(i, "everyone"), ctx);
  const one = await f.worker(asConversationId("c1"));
  t.after(() => one.close());
  await one.view.lease({ cwd: folder }, ctx);
  const servers = await until(
    one.view.leased,
    (s) => connected(s, "tools") && connected(s, "everyone"),
    ctx,
  );
  assert.equal(servers.find((s) => s.server === "tools")?.conversation, "c1");
  assert.equal(
    servers.find((s) => s.server === "tools")?.instructions,
    "Fixture tools for tests.",
  );
  const echo = await one.call("tools", "echo", { text: "hi" });
  assert.match(text(echo), /echo: hi/);
  const who = JSON.parse(
    ((await one.call("tools", "whoami", {})).content[0] as { text: string })
      .text,
  );
  assert.equal(who.cwd, folder);
  assert.deepEqual(who.roots, [{ uri: pathToFileURL(folder).href }]);
  assert.deepEqual(who.vars, {
    MCP_FIXTURE_SECRET: "s3cret",
    MCP_FIXTURE_MORE: "more",
  });
  const idOf = (list: readonly Instance[]) =>
    list.find((i) => i.server === "tools")?.id;
  const first = idOf(servers);
  const edit = (description: string, more: string | null) =>
    owner.upsert(
      {
        previous: "tools",
        name: "tools",
        enabled: true,
        config: {
          kind: "stdio",
          command: process.execPath,
          args: fixtureEntry().args,
          env: [
            { key: "MCP_FIXTURE_SECRET", value: null },
            { key: "MCP_FIXTURE_MORE", value: more },
          ],
          cwd: null,
          shared: false,
          timeoutSeconds: null,
          description,
        },
      },
      ctx,
    );
  // A description edit updates what the model reads, without a restart.
  await edit("Renamed tools", null);
  const described = await until(
    one.view.leased,
    (s) => s.find((i) => i.server === "tools")?.description === "Renamed tools",
    ctx,
  );
  assert.equal(idOf(described), first);
  // A configuration edit replaces the process: a call of a tool the old one listed is refused, not sent on.
  await edit("Renamed tools", "changed");
  await until(
    one.view.leased,
    (s) => connected(s, "tools") && idOf(s) !== first,
    ctx,
  );
  await assert.rejects(
    one.call("tools", "echo", {}, first),
    /changed since its tools were listed/,
  );

  const two = await f.worker(asConversationId("c2"));
  t.after(() => two.close());
  await two.view.lease({ cwd: folder }, ctx);
  await until(two.view.leased, (s) => connected(s, "tools"), ctx);
  const all = await until(
    owner.instances,
    (i) => i.filter((x) => x.server === "tools").length === 2,
    ctx,
  );
  assert.equal(all.filter((i) => i.server === "everyone").length, 1);

  // A crashed server reconnects with its tools still listed.
  await two.call("tools", "crash", {});
  await until(
    two.view.leased,
    (s) => s.some((i) => i.server === "tools" && i.status === "starting"),
    ctx,
  );
  const back = await until(two.view.leased, (s) => connected(s, "tools"), ctx);
  assert.ok(back.find((s) => s.server === "tools")?.tools.length);

  // A newer generation takes the conversation over: the older one's calls are refused.
  const newer = await f.worker(asConversationId("c2"), 2);
  t.after(() => newer.close());
  await newer.view.lease({ cwd: folder }, ctx);
  await assert.rejects(
    two.call("tools", "echo", {}),
    (error) =>
      error instanceof Error && /newer|Another worker/.test(error.message),
  );
  await assert.rejects(two.view.lease({ cwd: folder }, ctx), /newer worker/);

  // A worker's view ending releases its lease: its process stops; the shared one stays.
  await newer.close();
  await two.close();
  await until(
    owner.instances,
    (i) => i.filter((x) => x.server === "tools").length === 1,
    ctx,
  );

  // Turning a server off stops it; the worker's tools go.
  await owner.setEnabled({ name: "tools", enabled: false }, ctx);
  await until(
    one.view.leased,
    (s) => !s.some((i) => i.server === "tools"),
    ctx,
  );
  await assert.rejects(
    one.call("tools", "echo", {}),
    (error) =>
      error instanceof PluginError && error.code === "mcp_server_not_found",
  );
  // Two imports of one name at once: one adds it, the other skips it.
  const racing = () =>
    owner.importJson(
      {
        text: JSON.stringify({
          mcpServers: { race: { ...fixtureEntry(), enabled: false } },
        }),
      },
      ctx,
    );
  const raced = await Promise.all([racing(), racing()]);
  assert.deepEqual(
    raced.flatMap((r) => r.added),
    ["race"],
  );
  await owner.remove({ name: "everyone" }, ctx);
  await until(owner.instances, (i) => i.length === 0, ctx);
});
