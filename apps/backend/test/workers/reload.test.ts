import assert from "node:assert/strict";
import test from "node:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { workerFixture } from "#support/workers.ts";
import { ctx } from "#support/chord.ts";
import { expectVariant, until } from "#src/app/v1/index.ts";
import { ConversationFiles } from "#plugins/files/contract.ts";

test("an explicit worker rollout keeps the active run and serves the new code", async (t) => {
  const f = await workerFixture({ gated: [1] });
  t.after(() => f.close());
  const { conversationId: id, transcript } = await f.create();
  const key = `conversation|${id}`;
  const state = f.server.workers.workers.state;
  const before = (await until(state, (s) => s[key]?.status === "running", ctx))[
    key
  ];
  assert.ok(before?.status === "running");
  await f.waitForGate(t.signal);
  const files = expectVariant(
    await f.client.get(
      ConversationFiles,
      { conversation: id, watch: false },
      ctx,
    ),
    "owner",
  );
  const read = () => files.read({ path: "../outside" }, ctx);
  await assert.rejects(read(), /Invalid file path/);

  const path = join(f.root, "files/paths.ts");
  const code = await readFile(path, "utf8");
  await writeFile(
    path,
    code.replace(
      '"Invalid file path"',
      '"Choose a path inside the conversation"',
    ),
  );
  const built = await f.server.plugins.build(["@alex/files"], ctx);
  const result = await f.server.plugins.rollout(
    [f.server.workers.workers.step("workers")],
    built,
    ctx,
  );
  assert.equal(result.stopped, undefined);
  assert.ok(
    result.steps[0]?.hosts.some((host) => host.kind === "reloaded"),
    JSON.stringify(result),
  );
  await assert.rejects(read(), /Choose a path inside the conversation/);
  assert.ok(transcript.view.value.docs["pi.live"]?.run);
  await f.release();
  await until(
    transcript.view,
    (view) =>
      !view.docs["pi.live"]?.run &&
      view.entries.some((entry) =>
        entry.model?.some(
          (message) =>
            message.role === "assistant" &&
            message.content.some(
              (part) => part.type === "text" && part.text === "Answer",
            ),
        ),
      ),
    ctx,
  );
  const after = state.value[key];
  assert.ok(after?.status === "running");
  assert.equal(after.pid, before.pid);
});
