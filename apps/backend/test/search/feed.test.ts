import assert from "node:assert/strict";
import test from "node:test";
import { Conversation, until } from "@alex/app/v1";
import { workerFixture } from "#support/workers.ts";
import { ctx, asConversationId } from "#support/chord.ts";
import { Search, SearchIndex } from "#plugins/search/contract.ts";

/** Each worker has its own faux provider: answers follow the question (title requests get a plain title). */
const ANSWERS = `Array.from({length:20},()=>(context)=>{
  const text=JSON.stringify(context.messages.filter(m=>m.role==="user").at(-1)?.content??"");
  if(/title/i.test(text))return fauxAssistantMessage("Plain title");
  if(text.includes("walruses"))return fauxAssistantMessage("The walrus migrates north each spring.");
  if(text.includes("penguins"))return fauxAssistantMessage("Penguins prefer the southern ice.");
  return fauxAssistantMessage("Nothing to say.");
})`;

async function fixture(t: test.TestContext, failures?: true) {
  const f = await workerFixture({
    responses: ANSWERS,
    tokensPerSecond: 0,
    ...(failures && { failures }),
  });
  t.after(() => f.close());
  const ref = await f.client.get(Search, {}, ctx);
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
  const answered = async (
    transcript: Awaited<ReturnType<typeof f.create>>["transcript"],
  ) =>
    until(
      transcript.view,
      (view) =>
        !view.docs["pi.live"]?.run &&
        view.entries.some((e) => e.model?.some((m) => m.role === "assistant")),
      ctx,
    );
  const stopAll = async () => {
    for (const key of Object.keys(f.server.workers.workers.state.value))
      await f.server.workers.workers.stop(
        Conversation({
          id: asConversationId(key.slice("conversation|".length)),
        }),
        ctx,
      );
  };
  return { f, search, found, answered, stopAll };
}

test("a word in one answer finds that conversation only; search answers with every worker stopped; delete removes hits", async (t) => {
  const { f, search, found, answered, stopAll } = await fixture(t);
  const one = await f.create("Tell me about walruses");
  await answered(one.transcript);
  await one.chat.configure({ settled: true }, ctx);
  const two = await f.create("And penguins?");
  await answered(two.transcript);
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
  for (const held of [one.chat, one.transcript, two.chat, two.transcript])
    held.release();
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
  assert.deepEqual(await f.list.deleteSettled({}, ctx), { deleted: 1 });
  const after = await search("walrus");
  assert.deepEqual(after.messages, []);
  assert.deepEqual(after.conversations, []);
});

test("a killed worker catches up automatically without duplicate search hits", async (t) => {
  // Killing the worker reports its exit: collected, not printed.
  const { f, search, found, answered, stopAll } = await fixture(t, true);
  const one = await f.create("Tell me about walruses");
  await answered(one.transcript);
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
  one.transcript.release();
  await stopAll();
});
