import assert from "node:assert/strict";
import test from "node:test";
import { access, mkdir, rm, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { fork } from "node:child_process";
import { once } from "node:events";
import { compile, obj, str } from "@earendil-works/pi-schema";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import {
  fauxAssistantMessage,
  fauxToolCall,
  type FauxResponseFactory,
} from "@earendil-works/pi-ai/providers/faux";
import {
  defineDoc,
  LiveDoc,
  type ConversationId,
} from "@earendil-works/pi-durable";
import { testApp } from "../testing/test-app.js";
import { AlexConversationDoc } from "./conversation-doc.js";
import { watchConversation } from "./index.js";
import { decodeId } from "./ids.js";
import { retrySetting } from "../settings/settings.js";

async function until(check: () => Promise<boolean>) {
  const deadline = Date.now() + 8000;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error("Timed out");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
const body = (content = "Inspect the project") => ({
  requestId: randomUUID(),
  projectId: null,
  model: { provider: "faux", modelId: "faux-1" },
  thinking: "medium" as const,
  content,
});
test("HTTP create, concurrent retries, paging, configure, rename, settle, delete and restart dedupe", async (t) => {
  const fixture = await testApp({ tokensPerSecond: 100000 });
  t.after(() => fixture.cleanup());
  const { app, faux } = fixture;
  faux.setResponses([
    fauxAssistantMessage("Done"),
    fauxAssistantMessage('"Inspect project files"'),
  ]);
  const input = body();
  const responses = await Promise.all(
    [1, 2].map(() =>
      app.inject({
        method: "POST",
        url: "/api/conversations",
        payload: input,
        headers: { host: "localhost", origin: "http://localhost" },
      }),
    ),
  );
  assert.equal(responses[0]?.statusCode, 201);
  assert.deepEqual(responses[0]?.json(), responses[1]?.json());
  const id: string = responses[0]?.json().conversationId;
  await app.agent.get().harness.waitForIdle(BACKGROUND_CONTEXT);
  assert.equal(
    (await app.conversations.meta(id)).title,
    "Inspect project files",
  );
  const entries = await app.conversations.entries(id, { limit: 200 });
  assert.equal(
    entries.items.filter((entry) => entry.kind === "pi.user").length,
    1,
  );
  assert.equal(
    entries.items.filter((entry) => entry.kind === "pi.assistant").length,
    1,
  );
  const latest = await app.inject({
    url: `/api/conversations/${id}/entries?limit=1`,
  });
  assert.equal(latest.json().items.length, 1);
  const before = await app.inject({
    url: `/api/conversations/${id}/entries?max=${latest.json().items[0].id - 1}&limit=200`,
  });
  assert.equal(before.json().items.length, entries.items.length - 1);
  assert.equal(
    (await app.inject({ url: `/api/conversations/${id}/entries?limit=999` }))
      .statusCode,
    400,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        headers: { host: "localhost", origin: "http://localhost" },
        url: "/api/conversations",
        payload: { ...input, requestId: randomUUID(), content: " " },
      })
    ).statusCode,
    400,
  );
  assert.equal(
    (
      await app.conversations.update(id, {
        title: "My title",
        thinking: "low",
        settled: true,
      })
    ).status,
    "settled",
  );
  assert.equal((await app.conversations.meta(id)).thinking, "low");
  assert.equal(
    (await app.conversations.update(id, { settled: false })).status,
    "waiting",
  );
  await assert.rejects(
    app.conversations.update(id, {
      model: { provider: "missing", modelId: "missing" },
    }),
    /provider/,
  );
  const cwd = (await app.conversations.meta(id)).cwd;
  await access(cwd);
  await app.close();
  const reopened = await testApp({
    home: fixture.home,
    tokensPerSecond: 100000,
  });
  t.after(() => reopened.cleanup());
  assert.deepEqual(await reopened.app.conversations.create(input), {
    conversationId: id,
  });
  assert.equal((await reopened.app.conversations.meta(id)).title, "My title");
  await reopened.app.conversations.delete(id);
  await assert.rejects(access(cwd));
  assert.equal(reopened.app.conversations.list().length, 0);
  assert.equal(
    (await reopened.app.inject({ url: `/api/conversations/${id}` })).json()
      .error.code,
    "conversation_deleted",
  );
  await reopened.app.conversations.delete(id); // retry-safe cleanup
});

test("steer precedes next model turn, follow-up follows answer, queued messages withdraw, busy rejects settling/continue", async (t) => {
  const { app, faux, cleanup } = await testApp({ tokensPerSecond: 100000 });
  t.after(cleanup);
  const seen: string[][] = [];
  faux.setResponses([
    fauxAssistantMessage(
      fauxToolCall("bash", { command: "printf working; sleep 0.4" }),
      { stopReason: "toolUse" },
    ),
    async (context) => {
      seen.push(
        context.messages
          .filter((message) => message.role === "user")
          .map((message) => String(message.content)),
      );
      return fauxAssistantMessage("First answer");
    },
    fauxAssistantMessage("A short automatic title"),
    async (context) => {
      seen.push(
        context.messages
          .filter((message) => message.role === "user")
          .map((message) => String(message.content)),
      );
      return fauxAssistantMessage("Follow-up answer");
    },
  ]);
  const { conversationId: id } = await app.conversations.create(
    body("First input"),
  );
  await until(
    async () =>
      !!(
        await app.agent
          .get()
          .harness.snapshot(
            LiveDoc,
            decodeId<ConversationId>(id),
            BACKGROUND_CONTEXT,
          )
      )?.tools,
  );
  await assert.rejects(
    app.conversations.update(id, { settled: true }),
    /before settling/,
  );
  const busy = await app.inject({
    method: "POST",
    headers: { host: "localhost", origin: "http://localhost" },
    url: `/api/conversations/${id}/continue`,
    payload: { requestId: randomUUID() },
  });
  assert.equal(busy.statusCode, 409);
  assert.equal(busy.json().error.code, "conversation_busy");
  const follow = await app.conversations.submit(id, {
    requestId: randomUUID(),
    content: "Follow-up",
    mode: "followUp",
  });
  const steerBody = {
    requestId: randomUUID(),
    content: "Steer",
    mode: "steer" as const,
  };
  const steer = await app.conversations.submit(id, steerBody);
  assert.deepEqual(await app.conversations.submit(id, steerBody), steer);
  const withdrawn = await app.conversations.submit(id, {
    requestId: randomUUID(),
    content: "Withdraw this",
    mode: "followUp",
  });
  await app.conversations.withdraw(id, withdrawn.submissionId);
  await app.agent.get().harness.waitForIdle(BACKGROUND_CONTEXT);
  assert.deepEqual(seen, [
    ["First input", "Steer"],
    ["First input", "Steer", "Follow-up"],
  ]);
  assert.ok(follow.submissionId);
  const entries = await app.conversations.entries(id, {});
  assert.equal(
    entries.items.filter((entry) => entry.kind === "pi.user").length,
    3,
  );
});

test("automatic titles use the provider's cheapest priced model", async (t) => {
  const rates = (rate: number) => ({
    input: rate,
    output: rate,
    cacheRead: 0,
    cacheWrite: 0,
  });
  const { app, faux, cleanup } = await testApp({
    tokensPerSecond: 100000,
    models: [
      { id: "faux-1", cost: rates(10) },
      { id: "faux-mini", cost: rates(1) },
    ],
  });
  t.after(cleanup);
  const used: string[] = [];
  const reply =
    (text: string) =>
    (...args: Parameters<FauxResponseFactory>) => {
      used.push(args[3].id);
      return fauxAssistantMessage(text);
    };
  faux.setResponses([reply("Done"), reply("Cheap title")]);
  const { conversationId: id } = await app.conversations.create(body());
  await app.agent.get().harness.waitForIdle(BACKGROUND_CONTEXT);
  assert.deepEqual(used, ["faux-1", "faux-mini"]);
  assert.equal((await app.conversations.meta(id)).title, "Cheap title");
});

test("abort records stopped, model error can continue, and user rename wins over automatic title", async (t) => {
  const { app, faux, cleanup } = await testApp({ tokensPerSecond: 100000 });
  t.after(cleanup);
  await app.settings.set(retrySetting, {
    maxRetries: 0,
    baseDelayMs: 0,
    maxAgentDelayMs: 0,
  });
  faux.setResponses([
    fauxAssistantMessage(fauxToolCall("bash", { command: "sleep 20" }), {
      stopReason: "toolUse",
    }),
  ]);
  const { conversationId: id } = await app.conversations.create(
    body("Stop this"),
  );
  const numeric = decodeId<ConversationId>(id);
  await until(
    async () =>
      !!(
        await app.agent
          .get()
          .harness.snapshot(LiveDoc, numeric, BACKGROUND_CONTEXT)
      )?.tools,
  );
  await app.conversations.abort(id);
  assert.equal(
    (
      await app.agent
        .get()
        .harness.snapshot(LiveDoc, numeric, BACKGROUND_CONTEXT)
    )?.runFailure?.reason,
    "aborted",
  );
  faux.setResponses([
    fauxAssistantMessage("", {
      stopReason: "error",
      errorMessage: "faux failure",
    }),
  ]);
  await app.conversations.continueRun(id, randomUUID());
  await app.agent.get().harness.waitForIdle(BACKGROUND_CONTEXT);
  assert.equal(
    (
      await app.agent
        .get()
        .harness.snapshot(LiveDoc, numeric, BACKGROUND_CONTEXT)
    )?.runFailure?.reason,
    "model_error",
  );
  faux.setResponses([fauxAssistantMessage("Recovered")]);
  await app.conversations.update(id, { title: "Keep my title" });
  await app.conversations.continueRun(id, randomUUID());
  await app.agent.get().harness.waitForIdle(BACKGROUND_CONTEXT);
  assert.equal((await app.conversations.meta(id)).title, "Keep my title");
  assert.equal(
    (
      await app.agent
        .get()
        .harness.snapshot(LiveDoc, numeric, BACKGROUND_CONTEXT)
    )?.runFailure,
    undefined,
  );
  assert.equal(
    (
      await app.agent
        .get()
        .harness.snapshot(AlexConversationDoc, numeric, BACKGROUND_CONTEXT)
    )?.titleSource,
    "user",
  );
});

test("project cwd, removed project metadata, unavailable model and missing project", async (t) => {
  const { app, home, faux, cleanup } = await testApp({
    tokensPerSecond: 100000,
  });
  t.after(cleanup);
  const path = join(home, "project");
  await mkdir(path);
  const project = await app.projects.add(path);
  faux.setResponses([
    fauxAssistantMessage("Done"),
    fauxAssistantMessage("Project title"),
  ]);
  const { conversationId: id } = await app.conversations.create({
    ...body(),
    projectId: project.id,
  });
  await app.agent.get().harness.waitForIdle(BACKGROUND_CONTEXT);
  assert.equal((await app.conversations.meta(id)).cwd, project.path);
  await app.projects.remove(project.id);
  assert.equal((await app.conversations.meta(id)).projectMissing, true);
  await app.conversations.delete(id);
  await access(path); // Project folders are never deleted.
  await assert.rejects(
    app.conversations.create({ ...body(), projectId: project.id }),
    /existing project/,
  );
  await assert.rejects(
    app.conversations.create({
      ...body(),
      model: { provider: "no-auth", modelId: "missing" },
    }),
    /provider/,
  );
  const second = await app.projects.add(path);
  await rm(path, { recursive: true });
  await assert.rejects(
    app.conversations.create({ ...body(), projectId: second.id }),
    /existing project/,
  );
});

test("deletion while working aborts and removes scratch; cached create retries reject deletion", async (t) => {
  const { app, faux, cleanup } = await testApp({ tokensPerSecond: 100000 });
  t.after(cleanup);
  faux.setResponses([
    fauxAssistantMessage(
      fauxToolCall("bash", { command: "printf started; sleep 20" }),
      { stopReason: "toolUse" },
    ),
  ]);
  const input = body("Delete while working");
  const { conversationId: id } = await app.conversations.create(input);
  const cwd = (await app.conversations.meta(id)).cwd;
  const numeric = decodeId<ConversationId>(id);
  await until(
    async () =>
      !!(
        await app.agent
          .get()
          .harness.snapshot(LiveDoc, numeric, BACKGROUND_CONTEXT)
      )?.tools,
  );
  await app.conversations.delete(id);
  await assert.rejects(access(cwd));
  assert.equal(app.conversations.list().length, 0);
  assert.equal(
    (
      await app.agent
        .get()
        .harness.snapshot(LiveDoc, numeric, BACKGROUND_CONTEXT)
    )?.runFailure?.reason,
    "aborted",
  );
  await assert.rejects(app.conversations.create(input), /deleted/);
});

test("entry pages use inclusive string bounds, traverse every page, and retain shell diagnostics", async (t) => {
  const { app, faux, cleanup } = await testApp({ tokensPerSecond: 100000 });
  t.after(cleanup);
  faux.setResponses([
    fauxAssistantMessage(
      fauxToolCall("bash", { command: "printf failure; exit 7" }),
      { stopReason: "toolUse" },
    ),
    fauxAssistantMessage("Command failed"),
    fauxAssistantMessage("Shell failure title"),
  ]);
  const { conversationId: id } = await app.conversations.create(body());
  await app.agent.get().harness.waitForIdle(BACKGROUND_CONTEXT);
  const conversation = await app.agent
    .get()
    .harness.conversation(decodeId<ConversationId>(id), BACKGROUND_CONTEXT);
  assert.ok(conversation);
  for (let n = 0; n < 130; n++)
    await conversation.commit(
      (tx) =>
        tx.appendEntry(conversation.id, { kind: "app.note", data: String(n) }),
      BACKGROUND_CONTEXT,
    );
  let max: string | undefined;
  const seen = new Set<number>();
  do {
    const response = await app.inject({
      url: `/api/conversations/${id}/entries?limit=30${max ? `&max=${max}` : ""}`,
    });
    assert.equal(response.statusCode, 200);
    const page =
      response.json<Awaited<ReturnType<typeof app.conversations.entries>>>();
    assert.ok(!page.next || typeof page.next === "string");
    for (const entry of page.items) {
      assert.equal(seen.has(entry.id), false);
      seen.add(entry.id);
      for (const message of entry.model ?? [])
        if (message.role === "toolResult") {
          assert.deepEqual(message.details, {
            structuredOutput: {
              output: "failure",
              exitCode: 7,
              truncated: false,
            },
          });
          assert.equal(message.isError, true);
          assert.match(JSON.stringify(entry.data), /exit_code/);
        }
    }
    max = page.next;
  } while (max);
  assert.equal(
    seen.size,
    (await app.conversations.entries(id, { limit: 200 })).items.length,
  );
  const ordered = [...seen].sort((a, b) => a - b);
  const [first, second, third] = ordered;
  const ascending = await app.conversations.entries(id, {
    min: String(first),
    max: String(third),
    order: "ascending",
    limit: 2,
  });
  assert.deepEqual(
    ascending.items.map((entry) => entry.id),
    [first, second],
  );
  assert.ok(Number(ascending.next) > (second ?? 0));
  assert.equal(
    (
      await app.inject({
        url: `/api/conversations/${id}/entries?max=9007199254740993`,
      })
    ).statusCode,
    400,
  );
});

test("SIGKILL mid-stream resumes the persisted run without duplicating its input", {
  timeout: 20000,
}, async (t) => {
  const home = await mkdtemp(join(tmpdir(), "alex-crash-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const child = fork(
    new URL("./testing/crash-worker.ts", import.meta.url),
    [home],
    {
      execArgv: ["--import", "tsx"],
      stdio: ["ignore", "ignore", "pipe", "ipc"],
    },
  );
  let stderr = "";
  child.stderr?.on("data", (data) => {
    stderr += String(data);
  });
  t.after(() => {
    child.kill("SIGKILL");
  });
  const message: unknown = await Promise.race([
    once(child, "message", { signal: AbortSignal.timeout(10000) }).then(
      ([message]) => message,
    ),
    once(child, "exit").then(([code]) => {
      throw new Error(`Worker exited ${code}: ${stderr}`);
    }),
  ]);
  const ready = compile(obj({ conversationId: str() }));
  assert.ok(ready.check(message));
  const exited = once(child, "exit");
  child.kill("SIGKILL");
  await exited;
  const reopened = await testApp({ home, tokensPerSecond: 100000 });
  t.after(() => reopened.cleanup());
  await reopened.app.agent.get().harness.waitForIdle(BACKGROUND_CONTEXT);
  const page = await reopened.app.conversations.entries(
    message.conversationId,
    { limit: 200 },
  );
  assert.equal(
    page.items.filter((entry) => entry.kind === "pi.user").length,
    1,
  );
  assert.ok(
    page.items.some((entry) =>
      entry.model?.some(
        (message) =>
          message.role === "assistant" && message.stopReason === "stop",
      ),
    ),
  );
  assert.equal(
    (await reopened.app.conversations.meta(message.conversationId)).status,
    "waiting",
  );
});

test("v1 conversation documents migrate and incomplete creation retries admit their first message", async (t) => {
  const fixture = await testApp({ tokensPerSecond: 100000 });
  t.after(() => fixture.cleanup());
  const legacy = defineDoc({
    kind: "alex.conversation",
    checkpointWhen: () => true,
    version: 1,
    scope: "conversation",
    history: "latest",
    fork: "current",
    initial: () => ({
      title: "Legacy",
      projectId: null,
      scratch: false,
      settled: false,
      deletedAt: null,
      createdAt: 1,
    }),
  });
  const conversation = await fixture.app.agent.get().harness.createConversation(
    {
      ownership: { kind: "ownerless" },
      init: async (tx, id) => {
        await tx.doc(legacy, id);
      },
    },
    BACKGROUND_CONTEXT,
  );
  // Simulate the narrow crash window between creation and admission using the low-level fixture API.
  const pending = body("First message after a crash");
  const cwd = (await fixture.app.scratch.createScratch()).path;
  const incomplete = await fixture.app.agent.get().harness.createConversation(
    {
      ownership: { kind: "ownerless" },
      agent: { cwd, model: pending.model, thinkingLevel: pending.thinking },
      init: async (tx, id) => {
        Object.assign(await tx.doc(AlexConversationDoc, id), {
          title: pending.content,
          titleSource: "auto",
          projectId: null,
          scratch: true,
          settled: false,
          deletedAt: null,
          createdAt: Date.now(),
          requestId: pending.requestId,
        });
      },
    },
    BACKGROUND_CONTEXT,
  );
  await fixture.app.close();
  const reopened = await testApp({
    home: fixture.home,
    tokensPerSecond: 100000,
  });
  t.after(() => reopened.cleanup());
  assert.equal(
    (
      await reopened.app.agent
        .get()
        .harness.snapshot(
          AlexConversationDoc,
          conversation.id,
          BACKGROUND_CONTEXT,
        )
    )?.titleSource,
    "auto",
  );
  assert.deepEqual(await reopened.app.conversations.create(pending), {
    conversationId: String(incomplete.id),
  });
  await reopened.app.agent.get().harness.waitForIdle(BACKGROUND_CONTEXT);
  assert.equal(
    (
      await reopened.app.conversations.entries(String(incomplete.id), {})
    ).items.filter((entry) => entry.kind === "pi.user").length,
    1,
  );
});

test("closing mid-generation and resuming keeps one input and finishes the run", async (t) => {
  const fixture = await testApp({ tokensPerSecond: 10 });
  t.after(() => fixture.cleanup());
  fixture.faux.setResponses([
    fauxAssistantMessage(
      "A long answer that will be interrupted during streaming",
    ),
  ]);
  const input = body("Resume me");
  const { conversationId: id } = await fixture.app.conversations.create(input);
  await until(async () => {
    const watch = await watchConversation(fixture.app.agent, id);
    const streaming = !!watch.value.docs["pi.live"]?.generation;
    await watch.stop();
    return streaming;
  });
  await fixture.app.close();
  const reopened = await testApp({
    home: fixture.home,
    tokensPerSecond: 100000,
  });
  t.after(() => reopened.cleanup());
  await reopened.app.agent.get().harness.waitForIdle(BACKGROUND_CONTEXT);
  const page = await reopened.app.conversations.entries(id, { limit: 200 });
  assert.equal(
    page.items.filter((entry) => entry.kind === "pi.user").length,
    1,
  );
  assert.ok(
    page.items.some((entry) =>
      entry.model?.some(
        (message) =>
          message.role === "assistant" && message.stopReason === "stop",
      ),
    ),
  );
  assert.equal((await reopened.app.conversations.meta(id)).status, "waiting");
});
