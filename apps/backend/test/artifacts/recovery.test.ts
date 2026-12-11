import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testPlugin } from "@earendil-works/chord/plugins";
import type { ToolExecutionApi } from "@earendil-works/pi-durable";
import { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
import { Conversation, type AlexPrincipal } from "#src/app/v1/index.ts";
import { Extensions } from "#src/app/v1/worker.ts";
import { WORKER_PACKAGES } from "#src/hosts/host-packages.ts";
import { PLUGINS_DIRECTORY } from "#src/hosts/plugins.ts";
import { ArtifactData } from "#plugins/artifacts/contract.ts";
import { ctx, asConversationId } from "#support/chord.ts";

/** The worker plugin alone, its tool called as Durable calls it: a recovered task runs `execute` again. */
async function artifactTool() {
  const cwd = await mkdtemp(join(tmpdir(), "alex-artifacts-"));
  const plugin = await testPlugin<AlexPrincipal>(
    join(PLUGINS_DIRECTORY, "artifacts"),
    {
      kind: "worker",
      api: { name: "@alex/app", versions: ["v1"] },
      modules: WORKER_PACKAGES,
      address: Conversation({ id: asConversationId("c") }),
      principal: {
        kind: "worker",
        conversation: asConversationId("c"),
        generation: 1,
      },
    },
    ctx,
  );
  const data = await plugin.host.get(ArtifactData, {}, ctx);
  const extension = [...plugin.contributions(Extensions)]
    .flatMap((entry) => Object.values(entry.value))
    .find((value) => value.name === "alex.artifacts");
  const env = new NodeExecutionEnv({ cwd });
  const run = async (
    task: number,
    name: string,
    args: Record<string, unknown>,
  ) => {
    const tool = extension?.tools?.find((each) => each.name === name);
    assert.ok(tool);
    const result = await tool.execute(
      args,
      {
        taskId: task,
        callId: "call-1",
        env,
        getTask: async () => ({ owner: undefined }),
        details: async () => {},
      } as unknown as ToolExecutionApi,
      ctx,
    );
    assert.ok(result.output, `${name} should return a result without parking`);
    return result;
  };
  return {
    cwd,
    data,
    run,
    async close() {
      await plugin.close(ctx);
      await rm(cwd, { recursive: true, force: true });
    },
  };
}

test("a recovered task answers the version it wrote; another task with the same call ID writes", async (t) => {
  const f = await artifactTool();
  t.after(() => f.close());
  await writeFile(join(f.cwd, "page.html"), "<p>one</p>");
  const write = { path: "page.html", title: "Page" };
  const first = await f.run(7, "artifact_write", write);
  assert.equal(first.isError, undefined);
  // The task restarts after its version committed, and the file is gone by then.
  await rm(join(f.cwd, "page.html"));
  const again = await f.run(7, "artifact_write", write);
  assert.deepEqual(again.details, first.details);
  assert.equal(again.isError, undefined);

  const edit = {
    id: "page",
    edits: [{ old: "one", new: "two" }],
  };
  assert.equal((await f.run(8, "artifact_edit", edit)).isError, undefined);
  assert.deepEqual(
    (await f.run(8, "artifact_edit", edit)).details,
    (await f.run(8, "artifact_edit", edit)).details,
  );
  // Task 9 reuses the model's call ID: it is its own call.
  const other = await f.run(9, "artifact_write", {
    id: "page",
    content: "<p>three</p>",
  });
  assert.deepEqual(other.details, {
    artifact: { id: "page", kind: "html", title: "Page", version: 3 },
  });
  assert.equal(
    (await f.data.read({ id: "page" }, ctx)).content,
    "<p>three</p>",
  );
  assert.equal(
    (await f.data.read({ id: "page", version: 2 }, ctx)).content,
    "<p>two</p>",
  );
});
