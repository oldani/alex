import assert from "node:assert/strict";
import test from "node:test";
import { Conversation, until } from "@alex/app/v1";
import { workerFixture } from "../../src/testing/workers.ts";
import { ctx } from "../../src/testing/chord.ts";
import { Search, SearchIndex } from "./contract.ts";

/** Each worker has its own faux provider: answers follow the question (title requests get a plain title). */
const ANSWERS = `Array.from({length:20},()=>(context)=>{
  const text=JSON.stringify(context.messages.filter(m=>m.role==="user").at(-1)?.content??"");
  if(/title/i.test(text))return fauxAssistantMessage("Plain title");
  if(text.includes("walruses"))return fauxAssistantMessage("The walrus migrates north each spring.");
  if(text.includes("penguins"))return fauxAssistantMessage("Penguins prefer the southern ice.");
  return fauxAssistantMessage("Nothing to say.");
})`;

async function fixture(t: test.TestContext) {
  const f = await workerFixture({ responses: ANSWERS, tokensPerSecond: 0 });
  t.after(() => f.close());
  const ref = await f.client.get(Search, {}, ctx);
  if (ref.variant !== "owner") throw new Error("owner");
  const search = (query: string) => ref.search({ query }, ctx);
  /** Waits until `query` finds a message (the worker's catch-up is asynchronous). */
  const found = async (query: string) => {
    for (let i = 0; i < 200; i++) {
      const results = await search(query);
      if (results.messages.length) return results;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`No hit for ${query}`);
  };
  const answered = async (chat: Awaited<ReturnType<typeof f.create>>["chat"]) =>
    until(
      chat.view,
      (view) =>
        !view.docs["pi.live"]?.run &&
        view.entries.some((e) => e.model?.some((m) => m.role === "assistant")),
      ctx,
    );
  const stopAll = async () => {
    for (const key of Object.keys(f.server.workers.workers.state.value))
      await f.server.workers.workers.stop(
        Conversation({ id: key.slice("conversation|".length) }),
        ctx,
      );
  };
  return { f, ref, search, found, answered, stopAll };
}

test("a word in one answer finds that conversation only; search answers with every worker stopped; delete removes hits", {
  timeout: 60000,
}, async (t) => {
  const { f, search, found, answered, stopAll } = await fixture(t);
  const one = await f.create("Tell me about walruses");
  await answered(one.chat);
  const two = await f.create("And penguins?");
  await answered(two.chat);
  const walrus = await found("walrus migrates");
  assert.deepEqual(
    walrus.messages.map((hit) => [hit.conversation, hit.role]),
    [[one.conversationId, "assistant"]],
  );
  assert.ok(walrus.messages[0]?.snippet.includes("\u0002walrus\u0003"));
  const penguin = await found("southern ice");
  assert.deepEqual(
    penguin.messages.map((hit) => hit.conversation),
    [two.conversationId],
  );
  // The typed text of a user message is indexed too, and titles match by substring.
  const typed = await found("walruses");
  assert.equal(typed.messages[0]?.role, "user");
  one.chat.release();
  two.chat.release();
  await stopAll();
  assert.deepEqual(
    Object.values(f.server.workers.workers.state.value).filter(
      (state) => state.status === "running",
    ),
    [],
  );
  // "walrus" prefix: the question ("walruses") and its answer.
  const stopped = await search("walrus");
  assert.equal(stopped.messages.length, 2);
  assert.ok(
    stopped.messages.every((hit) => hit.conversation === one.conversationId),
  );
  assert.deepEqual(Object.keys(f.server.workers.workers.state.value), []);
  await f.list.delete({ id: one.conversationId }, ctx);
  const after = await search("walrus");
  assert.deepEqual(after.messages, []);
  assert.deepEqual(after.conversations, []);
});

test("a killed worker re-indexes from its cursor without duplicates; a rebuild re-indexes a stopped conversation", {
  timeout: 60000,
}, async (t) => {
  const { f, ref, search, found, answered, stopAll } = await fixture(t);
  const one = await f.create("Tell me about walruses");
  await answered(one.chat);
  await found("walrus migrates");
  const id = one.conversationId;
  // Drop the index's rows (the cursor goes to 0), then kill the worker: the next one catches up from the start.
  await f.server.host.root(
    async (c) => (await c.get(SearchIndex, {})).forget({ conversation: id }, c),
    ctx,
  );
  const state = f.server.workers.workers.state.value[`conversation|${id}`];
  assert.ok(state && state.status === "running");
  process.kill(state.pid, "SIGKILL");
  await until(
    f.server.workers.workers.state,
    (s) => {
      const v = s[`conversation|${id}`];
      return v?.status === "running" && v.pid !== state.pid;
    },
    ctx,
  );
  const again = await found("walrus migrates");
  assert.equal(again.messages.length, 1);
  assert.equal((await search("walruses")).messages.length, 1);
  one.chat.release();
  await stopAll();
  // Rebuild: the index is cleared and the stopped conversation's worker scans again, then stops.
  const seen: unknown[] = [];
  const watch = await ref.rebuilding.watch(ctx);
  watch.start(async (call) => {
    if (call.kind === "value") seen.push(call.value);
  });
  await ref.rebuild({}, ctx);
  await until(ref.rebuilding, (value) => value === null, ctx);
  await watch.stop();
  // Progress was shown: the total, then each conversation done.
  assert.ok(
    seen.some(
      (value) =>
        value !== null &&
        typeof value === "object" &&
        "total" in value &&
        value.total === 1,
    ),
    JSON.stringify(seen),
  );
  const rebuilt = await search("walrus");
  assert.equal(rebuilt.messages.length, 2);
  // The worker the rebuild started stops through the idle check (brief while rebuilding), not by force.
  await until(
    f.server.workers.workers.state,
    (s) => s[`conversation|${id}`] === undefined,
    ctx,
  );
});

test("a rebuild never stops a worker in use", { timeout: 60000 }, async (t) => {
  const { f, ref, found, answered } = await fixture(t);
  const one = await f.create("Tell me about walruses");
  await answered(one.chat);
  await found("walrus migrates");
  const key = `conversation|${one.conversationId}`;
  const before = f.server.workers.workers.state.value[key];
  assert.ok(before && before.status === "running");
  await ref.rebuild({}, ctx);
  await until(ref.rebuilding, (value) => value === null, ctx);
  // Longer than the brief idle timeout and its once-a-second check: the held worker stays.
  await new Promise((resolve) => setTimeout(resolve, 3500));
  const after = f.server.workers.workers.state.value[key];
  assert.ok(after && after.status === "running" && after.pid === before.pid);
  assert.equal((await found("walrus migrates")).messages.length, 1);
});
