import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { fauxAssistantMessage } from "@earendil-works/pi-ai/providers/faux";
import { testApp } from "./testing/test-app.js";

const headers = { host: "localhost", origin: "http://localhost" };

test("resources, files, and command expansion follow the conversation's cwd", async (t) => {
  const fixture = await testApp({ tokensPerSecond: 100000 });
  const repo = await realpath(await mkdtemp(join(tmpdir(), "alex-repo-")));
  t.after(async () => {
    await fixture.cleanup();
    await rm(repo, { recursive: true, force: true });
  });
  const { app, home, faux } = fixture;
  await mkdir(join(repo, ".git"));
  await writeFile(join(repo, ".git", "HEAD"), "ref: refs/heads/main\n");
  await writeFile(join(repo, "AGENTS.md"), "Use tabs.");
  await mkdir(join(repo, "src"));
  await writeFile(join(repo, "src", "main.ts"), "");
  await mkdir(join(repo, ".agents", "prompts"), { recursive: true });
  await writeFile(
    join(repo, ".agents", "prompts", "fix.md"),
    "---\ndescription: Fix an issue\nargument-hint: <issue>\n---\nFix issue $1 now.",
  );
  await mkdir(join(home, "skills", "deploy"), { recursive: true });
  await writeFile(
    join(home, "skills", "deploy", "SKILL.md"),
    "---\nname: deploy\ndescription: Deploy the app.\n---\nRun the deploy.",
  );
  await mkdir(join(home, "skills", "broken"), { recursive: true });
  await writeFile(join(home, "skills", "broken", "SKILL.md"), "no frontmatter");

  const project = await app.inject({
    method: "POST",
    url: "/api/projects",
    payload: { path: repo },
    headers,
  });
  const projectId: string = project.json().project?.id ?? project.json().id;
  assert.ok(projectId);

  const resources = await app.inject({
    url: `/api/resources?projectId=${projectId}`,
  });
  assert.equal(resources.statusCode, 200);
  const value = resources.json();
  assert.deepEqual(
    value.contextFiles.map((file: { path: string }) => file.path),
    [join(repo, "AGENTS.md")],
  );
  assert.deepEqual(value.skills, [
    {
      name: "deploy",
      description: "Deploy the app.",
      path: join(home, "skills", "deploy", "SKILL.md"),
      scope: "global",
      modelInvocable: true,
    },
  ]);
  assert.deepEqual(value.templates, [
    {
      name: "fix",
      description: "Fix an issue",
      argumentHint: "<issue>",
      scope: "project",
    },
  ]);
  assert.match(value.diagnostics[0].message, /description is required/);

  const files = await app.inject({
    url: `/api/projects/${projectId}/files?q=main`,
  });
  assert.deepEqual(files.json(), {
    items: [{ path: "src/main.ts", kind: "file" }],
    truncated: false,
  });

  // The prompt of a project conversation carries its context file and the global skill.
  let system: unknown;
  const users: unknown[] = [];
  const answer = async (context: {
    messages: readonly { role: string; content?: unknown }[];
  }) => {
    system ??= context.messages.find((message) => message.role === "system");
    users.push(
      context.messages.filter((message) => message.role === "user").at(-1)
        ?.content,
    );
    return fauxAssistantMessage("Done");
  };
  faux.setResponses([answer, fauxAssistantMessage('"Title"'), answer, answer]);
  const created = await app.inject({
    method: "POST",
    url: "/api/conversations",
    payload: {
      requestId: randomUUID(),
      projectId,
      model: { provider: "faux", modelId: "faux-1" },
      thinking: "medium",
      content: "/fix 42",
    },
    headers,
  });
  const conversationId: string = created.json().conversationId;
  await app.agent.get().harness.waitForIdle(BACKGROUND_CONTEXT);
  // Templates and skills expand when admitted; the transcript keeps the expanded text.
  const send = async (content: string) => {
    await app.inject({
      method: "POST",
      url: `/api/conversations/${conversationId}/messages`,
      payload: { requestId: randomUUID(), content, mode: "steer" },
      headers,
    });
    await app.agent.get().harness.waitForIdle(BACKGROUND_CONTEXT);
  };
  await send("/skill:deploy staging");
  await send("/nope plain");
  assert.equal(users[0], "Fix issue 42 now.");
  assert.match(
    String(users[1]),
    /^<skill name="deploy" location="[^"]+">\nReferences are relative to [^\n]+\.\n\nRun the deploy\.\n<\/skill>\n\nstaging$/,
  );
  assert.equal(users[2], "/nope plain");
  const sections = (system as { sections?: Record<string, string> }).sections;
  assert.equal(
    sections?.project_context,
    `<project_context>\nProject-specific instructions and guidelines:\n\n<project_instructions path="${join(repo, "AGENTS.md")}">\nUse tabs.\n</project_instructions>\n</project_context>`,
  );
  assert.match(sections?.skills ?? "", /<name>deploy<\/name>/);
  assert.deepEqual(Object.keys(sections ?? {}), [
    "preamble",
    "tools",
    "rules",
    "project_context",
    "skills",
    "cwd",
    "codemode",
  ]);

  const byConversation = await app.inject({
    url: `/api/conversations/${conversationId}/files?q=src/`,
  });
  assert.deepEqual(byConversation.json().items, [
    { path: "src/main.ts", kind: "file" },
  ]);
});

test("command retries reuse the admission without rereading resources or reopening the conversation", async (t) => {
  const fixture = await testApp({ tokensPerSecond: 100000 });
  t.after(() => fixture.cleanup());
  const { app, home, faux } = fixture;
  const dir = join(home, "skills", "deploy");
  const path = join(dir, "SKILL.md");
  await mkdir(dir, { recursive: true });
  await writeFile(
    path,
    "---\nname: deploy\ndescription: Deploy the app.\n---\nRun the deploy.",
  );
  faux.setResponses([
    fauxAssistantMessage("Done"),
    fauxAssistantMessage('"Deploy"'),
    fauxAssistantMessage("Done again"),
  ]);
  const expansion = t.mock.method(app.resources, "expand");
  const creation = {
    requestId: randomUUID(),
    projectId: null,
    model: { provider: "faux", modelId: "faux-1" },
    thinking: "medium" as const,
    content: "/skill:deploy initial",
  };
  const created = await app.conversations.create(creation);
  await app.agent.get().harness.waitForIdle(BACKGROUND_CONTEXT);
  const payload = {
    requestId: randomUUID(),
    content: "/skill:deploy staging",
    mode: "steer",
  };
  const send = () =>
    app.inject({
      method: "POST",
      url: `/api/conversations/${created.conversationId}/messages`,
      headers,
      payload,
    });
  const [admitted, duplicate] = await Promise.all([send(), send()]);
  assert.ok(admitted && duplicate);
  assert.equal(admitted.statusCode, 200);
  assert.equal(duplicate.statusCode, 200);
  assert.deepEqual(duplicate.json(), admitted.json());
  assert.equal(expansion.mock.callCount(), 2);
  await app.agent.get().harness.waitForIdle(BACKGROUND_CONTEXT);
  await app.conversations.update(created.conversationId, { settled: true });
  const calls = expansion.mock.callCount();
  await rm(path);

  const retries = await Promise.all([send(), send()]);
  for (const retry of retries) {
    assert.equal(retry.statusCode, 200);
    assert.deepEqual(retry.json(), admitted.json());
  }
  assert.deepEqual(await app.conversations.create(creation), created);
  assert.equal(expansion.mock.callCount(), calls);
  assert.equal(
    (await app.conversations.meta(created.conversationId)).status,
    "settled",
  );
  const entries = await app.conversations.entries(created.conversationId, {});
  assert.equal(
    entries.items.filter((entry) => entry.kind === "pi.user").length,
    2,
  );
});

test("scratch conversations get global resources only", async (t) => {
  const fixture = await testApp({ tokensPerSecond: 100000 });
  t.after(() => fixture.cleanup());
  const { app, home, faux } = fixture;
  await writeFile(join(home, "AGENTS.md"), "Global rules.");
  let system: { sections?: Record<string, string> } | undefined;
  faux.setResponses([
    async (context) => {
      system = context.messages.find(
        (message) => message.role === "system",
      ) as typeof system;
      return fauxAssistantMessage("Done");
    },
    fauxAssistantMessage('"Title"'),
  ]);
  const created = await app.inject({
    method: "POST",
    url: "/api/conversations",
    payload: {
      requestId: randomUUID(),
      projectId: null,
      model: { provider: "faux", modelId: "faux-1" },
      thinking: "medium",
      content: "hello",
    },
    headers,
  });
  const conversationId: string = created.json().conversationId;
  await app.agent.get().harness.waitForIdle(BACKGROUND_CONTEXT);
  // The scratch folder is inside ALEX_HOME, whose AGENTS.md is global: it loads once.
  assert.equal(
    system?.sections?.project_context,
    `<project_context>\nProject-specific instructions and guidelines:\n\n<project_instructions path="${join(home, "AGENTS.md")}">\nGlobal rules.\n</project_instructions>\n</project_context>`,
  );
  const resources = await app.inject({
    url: `/api/resources?conversationId=${conversationId}`,
  });
  assert.deepEqual(
    resources.json().contextFiles.map((file: { scope: string }) => file.scope),
    ["global"],
  );
});
