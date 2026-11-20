import { uuidv7 } from "@earendil-works/pi-ai";
import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  AgentState,
  ConversationView,
  LiveState,
  UsageState,
} from "@earendil-works/pi-durable";
import { until } from "#src/app/v1/index.ts";
import { withAbortSignal } from "@earendil-works/chord/context";
import { workerFixture } from "#support/workers.ts";
import { ctx } from "#support/chord.ts";
import { Chat } from "#plugins/chat/contract.ts";
import { Projects } from "#plugins/projects/contract.ts";
import { Search, SearchIndex } from "#plugins/search/contract.ts";
import { ConversationStatus } from "#plugins/status/contract.ts";

/** Answers name the question; a question with "slowly" streams long enough to be stopped. */
const ANSWERS = `Array.from({length:60},()=>(context)=>{
  const last=context.messages.filter(m=>m.role==="user").at(-1)?.content??"";
  const text=typeof last==="string"?last:last.map(p=>p.text??"").join("");
  if(text.includes("word title"))return fauxAssistantMessage("Plain title");
  if(text.includes("slowly"))return fauxAssistantMessage("Slow answer ".repeat(400));
  return fauxAssistantMessage("Answer to "+text);
})`;

type Fixture = Awaited<ReturnType<typeof workerFixture>>;
type Held = Awaited<ReturnType<Fixture["transcript"]>>;

const live = (view: ConversationView) =>
  (view.docs["pi.live"] as LiveState | undefined)?.run;
const said = (view: ConversationView, role: string, text: string) =>
  view.entries.find((entry) =>
    entry.model?.some(
      (message) =>
        message.role === role &&
        JSON.stringify(message.content).includes(JSON.stringify(text)),
    ),
  );
/** Waits for the answer to `text` on a settled branch. */
const answered = (transcript: Held, text: string) =>
  until(
    transcript.view,
    (view) => !live(view) && !!said(view, "assistant", `Answer to ${text}`),
    ctx,
  );
async function conversation(f: Fixture, first: string) {
  const created = await f.create(first);
  await answered(created.transcript, first);
  const send = async (text: string, transcript = created.transcript) => {
    await created.chat.send({ content: text, requestId: uuidv7() }, ctx);
    if (!text.includes("slowly")) await answered(transcript, text);
  };
  /** The entry ID of `text`, said by `role` on the branch `transcript` shows. */
  const entry = (role: string, text: string, transcript = created.transcript) =>
    String(said(transcript.view.value, role, text)?.id);
  const current = (branch: string) =>
    until(created.chat.branches, (value) => value.current === branch, ctx);
  return { ...created, send, entry, current };
}
const tokens = (usage: unknown) =>
  Object.values((usage as UsageState | undefined)?.models ?? {}).reduce(
    (sum, model) => sum + model.totalTokens,
    0,
  );

test("editing a message branches; the branch runs, stops, and leaves the original intact", {
  timeout: 60000,
}, async (t) => {
  const f = await workerFixture({ responses: ANSWERS, tokensPerSecond: 400 });
  t.after(() => f.close());
  const c = await conversation(f, "First");
  await c.send("Second");
  const title = await until(c.chat.meta, (m) => m.title === "Plain title", ctx);
  const picked = await c.chat.navigate(
    { entry: c.entry("user", "Second") },
    ctx,
  );
  assert.equal(picked.text, "Second");
  assert.notEqual(picked.branch, "1");
  await c.current(picked.branch);
  const branch = await f.transcript(c.conversationId, picked.branch);
  assert.ok(said(branch.view.value, "assistant", "Answer to First"));
  assert.ok(!said(branch.view.value, "user", "Second"));
  // The next message goes to the new branch; a run there is stopped, watched, and refuses switches.
  await c.send("Third slowly");
  await until(branch.view, (view) => !!live(view), ctx);
  const status = await f.client.get(ConversationStatus, {}, ctx);
  if (status.variant !== "owner") throw new Error("owner");
  await until(status.statuses, (s) => !!s[c.conversationId]?.working, ctx);
  await assert.rejects(
    c.chat.select({ branch: "1" }, ctx),
    /Stop the conversation first/,
  );
  await assert.rejects(
    c.chat.navigate({ entry: c.entry("user", "First", branch) }, ctx),
    /Stop the conversation first/,
  );
  await c.chat.stop({}, ctx);
  await until(branch.view, (view) => !live(view), ctx);
  await until(status.statuses, (s) => !s[c.conversationId]?.working, ctx);
  assert.ok(said(c.transcript.view.value, "assistant", "Answer to Second"));
  assert.ok(!said(c.transcript.view.value, "user", "Third slowly"));
  assert.equal(c.chat.meta.value.title, title.title);
});

test("branching from an answer: tree, labels, reuse, drops, model, and usage", {
  timeout: 60000,
}, async (t) => {
  const f = await workerFixture({ responses: ANSWERS, tokensPerSecond: 0 });
  t.after(() => f.close());
  const c = await conversation(f, "One");
  await c.send("Two");
  const answerOne = c.entry("assistant", "Answer to One");
  const answerTwo = c.entry("assistant", "Answer to Two");
  // An answer in the middle: continue after it, the composer untouched.
  const fork = await c.chat.navigate({ entry: answerOne }, ctx);
  assert.equal(fork.text, null);
  await c.current(fork.branch);
  const branch = await f.transcript(c.conversationId, fork.branch);
  await c.send("Three", branch);
  await c.send("Four", branch);
  const tree = await c.chat.tree({}, ctx);
  assert.deepEqual(tree.branches, [
    { id: "1", label: null },
    { id: fork.branch, label: "Answer to One" },
  ]);
  assert.equal(tree.current, fork.branch);
  const three = tree.nodes.find((node) => node.text === "Three");
  assert.deepEqual(
    { parent: three?.parent, branch: three?.branch },
    { parent: answerOne, branch: fork.branch },
  );
  assert.equal(
    tree.position,
    tree.nodes.find((node) => node.text === "Answer to Four")?.entry,
  );
  assert.equal(
    tree.nodes.find((node) => node.text === "Two")?.parent,
    answerOne,
  );
  // Spend covers every branch.
  const stats = await until(
    c.chat.stats,
    (value) =>
      value.tokens > tokens(c.transcript.view.value.docs["pi.usage"]) &&
      value.tokens > tokens(branch.view.value.docs["pi.usage"]),
    ctx,
  );
  assert.ok(stats.cost >= 0);
  // An entry the branch inherited forks from the branch that stores it, and hangs where it was picked.
  const again = await c.chat.navigate({ entry: answerOne }, ctx);
  assert.notEqual(again.branch, fork.branch);
  // Picking where the current branch already ends changes nothing.
  assert.deepEqual(await c.chat.navigate({ entry: answerOne }, ctx), again);
  await c.current(again.branch);
  await c.send("Five", await f.transcript(c.conversationId, again.branch));
  const five = (await c.chat.tree({}, ctx)).nodes.find(
    (node) => node.text === "Five",
  );
  assert.deepEqual(
    { parent: five?.parent, branch: five?.branch },
    { parent: answerOne, branch: again.branch },
  );
  // Branch 1's last answer reuses branch 1.
  assert.deepEqual(await c.chat.navigate({ entry: answerTwo }, ctx), {
    branch: "1",
    text: null,
  });
  await c.current("1");
  // A branch left without messages of its own is dropped.
  const empty = await c.chat.navigate({ entry: answerOne }, ctx);
  await c.current(empty.branch);
  assert.deepEqual(await c.chat.select({ branch: fork.branch }, ctx), {
    branch: fork.branch,
  });
  await c.current(fork.branch);
  const listed = ["1", fork.branch, again.branch];
  assert.deepEqual(
    c.chat.branches.value.branches.map((each) => each.id),
    listed,
  );
  // The conversation-wide model and thinking apply to the branch switched to.
  await c.chat.configure({ thinking: "high" }, ctx);
  await c.chat.select({ branch: "1" }, ctx);
  await until(
    c.transcript.view,
    (view) =>
      (view.docs["pi.agent"] as AgentState | undefined)?.thinkingLevel ===
      "high",
    ctx,
  );
  // Labels never change once written.
  assert.deepEqual(
    (await c.chat.tree({}, ctx)).branches.map((each) => each.label),
    [null, "Answer to One", "Answer to One"],
  );
  // A reload of the chat plugin keeps a held branch and the current branch.
  await c.chat.select({ branch: fork.branch }, ctx);
  await c.current(fork.branch);
  const path = join(f.root, "chat/worker.ts");
  await writeFile(path, `${await readFile(path, "utf8")}\n// reloaded\n`);
  const built = await f.server.plugins.build(["@alex/chat"], ctx);
  assert.ok(
    await f.server.plugins.rollout(
      [
        f.server.plugins.step("server", f.server.host),
        f.server.workers.workers.step("workers"),
      ],
      built,
      ctx,
    ),
  );
  await c.send("Six", branch);
  assert.equal(c.chat.branches.value.current, fork.branch);
});

test("before the first message, a created branch runs tools in the project", {
  timeout: 30000,
}, async (t) => {
  const f = await workerFixture({
    responses:
      '[fauxAssistantMessage("Hello back"),fauxAssistantMessage("Cwd title"),fauxAssistantMessage(fauxToolCall("bash",{command:"pwd > tool-cwd.txt"}),{stopReason:"toolUse"}),fauxAssistantMessage("Done")]',
    tokensPerSecond: 0,
  });
  t.after(() => f.close());
  const cwd = join(f.home, "project");
  await mkdir(cwd);
  const projects = await f.client.get(Projects, {}, ctx);
  const project = await projects.add({ path: cwd }, ctx);
  const { conversationId: id } = await f.list.create(
    {
      id: uuidv7(),
      projectId: project.id,
      model: { provider: "faux", modelId: "faux-1" },
      thinking: "off",
      content: "Hello",
      requestId: "hello",
    },
    ctx,
  );
  const chat = await f.client.get(Chat, { conversation: id }, ctx);
  const original = await f.transcript(id);
  const view = await until(
    original.view,
    (v) => !live(v) && !!said(v, "assistant", "Hello back"),
    ctx,
  );
  await until(chat.meta, (m) => m.title === "Cwd title", ctx);
  const picked = await chat.navigate(
    { entry: String(said(view, "user", "Hello")?.id) },
    ctx,
  );
  assert.equal(picked.text, "Hello");
  await until(chat.branches, (b) => b.current === picked.branch, ctx);
  await chat.send({ content: "Print cwd", requestId: "cwd" }, ctx);
  const created = await f.transcript(id, picked.branch);
  await until(
    created.view,
    (v) => v.entries.some((e) => e.model?.some((m) => m.role === "toolResult")),
    ctx,
  );
  assert.equal((await readFile(join(cwd, "tool-cwd.txt"), "utf8")).trim(), cwd);
  await chat.stop({}, ctx);
});

test("search finds each branch's messages, also after the index is rebuilt", {
  timeout: 60000,
}, async (t) => {
  const f = await workerFixture({ responses: ANSWERS, tokensPerSecond: 0 });
  t.after(() => f.close());
  const ref = await f.client.get(Search, {}, ctx);
  if (ref.variant !== "owner") throw new Error("owner");
  /** Waits until `query` finds a question and its answer (the worker's catch-up is asynchronous). */
  const found = async (query: string) => {
    for (let i = 0; i < 200; i++) {
      const { messages } = await ref.search({ query }, ctx);
      if (messages.length === 2) return messages;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`No hit for ${query}`);
  };
  const c = await conversation(f, "Tell me about walruses");
  const fork = await c.chat.navigate(
    { entry: c.entry("assistant", "Answer to Tell me about walruses") },
    ctx,
  );
  await c.current(fork.branch);
  const branch = await f.transcript(c.conversationId, fork.branch);
  await c.send("And penguins", branch);
  const expect = async () => {
    const penguins = await found("penguins");
    assert.ok(penguins.every((hit) => hit.branch === Number(fork.branch)));
    const walruses = await found("walruses");
    assert.ok(walruses.every((hit) => hit.branch === 1));
  };
  await expect();
  // Drop the index's rows and restart the worker: it catches up from 0 over every branch.
  const id = c.conversationId;
  await f.server.host.root(
    async (h) => (await h.get(SearchIndex, {})).forget({ conversation: id }, h),
    ctx,
  );
  assert.deepEqual((await ref.search({ query: "penguins" }, ctx)).messages, []);
  const states = f.server.workers.workers.state;
  const old = states.value[`conversation|${id}`];
  assert.ok(old && old.status === "running");
  process.kill(old.pid, "SIGKILL");
  await until(
    states,
    (s) => {
      const v = s[`conversation|${id}`];
      return v?.status === "running" && v.pid !== old.pid;
    },
    ctx,
  );
  await expect();
});

test("sends stay with the current branch: a retry after a switch, a send racing a switch", {
  timeout: 60000,
}, async (t) => {
  const f = await workerFixture({ responses: ANSWERS, tokensPerSecond: 0 });
  t.after(() => f.close());
  const c = await conversation(f, "One");
  const requestId = uuidv7();
  const first = await c.chat.send({ content: "Two", requestId }, ctx);
  await answered(c.transcript, "Two");
  const fork = await c.chat.navigate(
    { entry: c.entry("assistant", "Answer to One") },
    ctx,
  );
  await c.current(fork.branch);
  // The answer to the first send was lost; its retry after the switch is the same submission.
  assert.deepEqual(
    await c.chat.send({ content: "Two", requestId }, ctx),
    first,
  );
  const branch = await f.transcript(c.conversationId, fork.branch);
  assert.ok(!said(branch.view.value, "user", "Two"));
  // The message lands on the branch that was current when its send committed.
  const [sent, switched] = await Promise.allSettled([
    c.chat.send({ content: "Three", requestId: uuidv7() }, ctx),
    c.chat.select({ branch: "1" }, ctx),
  ]);
  assert.equal(sent.status, "fulfilled");
  if (switched.status === "rejected") {
    assert.match(String(switched.reason), /Stop the conversation first/);
    await answered(branch, "Three");
  } else {
    // The send can finish before a successful switch or start after it.
    const wait = new AbortController();
    const settled = (transcript: Held) =>
      until(
        transcript.view,
        (v) => !live(v) && !!said(v, "assistant", "Answer to Three"),
        withAbortSignal(wait.signal, ctx),
      );
    try {
      await Promise.race([settled(c.transcript), settled(branch)]);
    } finally {
      wait.abort();
    }
  }
  assert.notEqual(
    !!said(c.transcript.view.value, "user", "Three"),
    !!said(branch.view.value, "user", "Three"),
  );
});
