import assert from "node:assert/strict";
import test from "node:test";
import { access, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import {
  fauxAssistantMessage,
  fauxToolCall,
} from "@earendil-works/pi-ai/providers/faux";
import { LiveDoc, type ConversationId } from "@earendil-works/pi-durable";
import { testApp } from "../testing/test-app.js";
import { AlexConversationDoc } from "./conversation-doc.js";
import { decodeId, watchConversation } from "./index.js";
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
    url: `/api/conversations/${id}/entries?before=${latest.json().items[0].id}&limit=200`,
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
