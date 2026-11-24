import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { uuidv7 } from "@earendil-works/pi-ai";
import type { ConversationView } from "@earendil-works/pi-durable";
import { expectVariant, textOf, until } from "@alex/app/v1";
import { runGit } from "#src/app/v1/node/git-process.ts";
import { ctx } from "#support/chord.ts";
import { gitRepo } from "#support/git.ts";
import { workerFixture } from "#support/workers.ts";
import { Projects } from "#plugins/projects/contract.ts";
import {
  ConversationReview,
  ConversationReviews,
  Reviews,
} from "#plugins/reviews/contract.ts";

/**
 * Each conversation calls report_review twice with the same call ID (a replay), then answers text. Only a review
 * conversation has the tool, so the parent's calls fail.
 */
const RESPONSES = `Array.from({length: 40}, () => ((context) => {
  const last = context.messages.at(-1);
  const title = typeof last?.content === "string" && last.content.startsWith("Give a 3–6 word title");
  return !title && context.messages.filter((m) => m.role === "toolResult").length < 2
    ? fauxAssistantMessage(fauxToolCall("report_review", {report: "## Open\\n1. c.txt:1 needs a newline.\\n\\n## Fixed\\nNone"}, {id: "report-1"}), {stopReason: "toolUse"})
    : fauxAssistantMessage("Answer");
}) as FauxResponseFactory)`;

const code = (expected: string) => (error: Error & { code?: string }) =>
  error.code === expected;
const messages = (view: ConversationView) =>
  view.entries.flatMap((entry) => entry.model ?? []);
const idle = (view: ConversationView) =>
  !view.docs["pi.live"]?.run &&
  messages(view).some((m) => m.role === "assistant");

test("a review works in its parent's worktree and reports back to it", async (t) => {
  const repo = await gitRepo();
  const f = await workerFixture({
    tokensPerSecond: 1000,
    responses: RESPONSES,
  });
  t.after(async () => {
    await f.close();
    await repo.close();
  });
  const projects = await f.client.get(Projects, {}, ctx);
  const reviews = expectVariant(await f.client.get(Reviews, {}, ctx), "owner");
  const project = await projects.add({ path: repo.path }, ctx);
  const parent = await f.create("Work", {
    projectId: project.id,
    worktree: { base: "main", branch: "alex/work" },
  });
  const id = parent.conversationId;
  const { cwd } = await f.list.get({ id }, ctx);
  await until(parent.transcript.view, idle, ctx);
  const git = async (...args: string[]) =>
    (await runGit(args, { cwd })).stdout.toString().trim();
  const prepare = (target: Parameters<typeof reviews.prepare>[0]["target"]) =>
    reviews.prepare(
      { parent: id, target, instructions: "Check c.txt", autoReport: true },
      ctx,
    );

  await assert.rejects(
    prepare({ kind: "uncommitted" }),
    code("nothing_to_review"),
  );
  await writeFile(join(cwd, "c.txt"), "c");
  await git("add", "c.txt");
  await git("commit", "-qm", "Add c");
  const head = await git("rev-parse", "HEAD");
  const root = await git("rev-parse", "main");

  // Targets are resolved in the worktree and pinned; an empty or unknown one is refused before anything starts.
  const prepared = await prepare({ kind: "commit", ref: "HEAD" });
  assert.deepEqual(prepared.target, {
    kind: "commit",
    commit: head,
    subject: "Add c",
  });
  assert.ok(prepared.content.startsWith(`Review commit ${head.slice(0, 7)}`));
  assert.ok(prepared.content.includes(`git show ${head}`));
  assert.ok(prepared.content.endsWith("Check c.txt"));
  const range = await prepare({ kind: "range", from: root });
  assert.equal(range.target.kind === "range" && range.target.count, 2);
  assert.deepEqual((await prepare({ kind: "branch", base: "main" })).target, {
    kind: "branch",
    base: "main",
    mergeBase: root,
  });
  await assert.rejects(
    prepare({ kind: "commit", ref: "nope" }),
    code("commit_not_found"),
  );
  await assert.rejects(prepare({ kind: "commit", ref: "--output=x" }));
  await assert.rejects(
    prepare({ kind: "range", from: head, to: root }),
    code("invalid"),
  );
  // A review covers its conversation's folder, as the Changes panel does: a sibling folder's change isn't in it.
  await mkdir(join(repo.path, "sub"));
  await writeFile(join(repo.path, "sub", "s.txt"), "s\n");
  await repo.git("add", ".");
  await repo.git("commit", "-qm", "sub");
  const sub = await projects.add({ path: join(repo.path, "sub") }, ctx);
  const inSub = await f.create("In sub", { projectId: sub.id });
  await writeFile(join(repo.path, "sibling.txt"), "x\n");
  await assert.rejects(
    reviews.prepare(
      {
        parent: inSub.conversationId,
        target: { kind: "uncommitted" },
        instructions: "",
        autoReport: false,
      },
      ctx,
    ),
    code("nothing_to_review"),
  );

  const start = {
    id: uuidv7(),
    requestId: crypto.randomUUID(),
    parent: id,
    target: prepared.target,
    content: prepared.content,
    model: { provider: "faux", modelId: "faux-1" },
    thinking: "off" as const,
  };
  // A start that reuses another conversation's ID is refused, and leaves that conversation no review.
  await assert.rejects(
    reviews.start({ ...start, id, requestId: crypto.randomUUID() }, ctx),
    code("invalid"),
  );
  const notReview = expectVariant(
    await f.client.get(ConversationReview, { id }, ctx),
    "owner",
  );
  assert.equal(notReview.review.value, null);
  const started = await reviews.start(start, ctx);
  // A retried start answers the same conversation.
  assert.deepEqual(await reviews.start(start, ctx), started);
  const reviewer = started.conversationId;
  assert.equal((await f.list.get({ id: reviewer }, ctx)).cwd, cwd);
  const own = expectVariant(
    await f.client.get(ConversationReview, { id: reviewer }, ctx),
    "owner",
  );
  assert.equal(own.review.value?.parent, id);

  // The reviewer calls report_review: the parent gets the report as a message, and answers it.
  const listed = expectVariant(
    await f.client.get(ConversationReviews, { parent: id }, ctx),
    "owner",
  );
  // The second call replays the first (same call ID): one message, counted once.
  const reviewing = await f.transcript(reviewer);
  await until(
    reviewing.view,
    (v) =>
      idle(v) &&
      messages(v).filter((m) => m.role === "toolResult").length === 2,
    ctx,
  );
  const view = await until(
    parent.transcript.view,
    (v) =>
      idle(v) &&
      messages(v).some(
        (m) =>
          m.role === "user" && textOf(m.content).includes("<review-report"),
      ),
    ctx,
  );
  const reports = messages(view).filter(
    (m) => m.role === "user" && textOf(m.content).includes("<review-report"),
  );
  assert.equal(reports.length, 1);
  assert.equal(listed.reviews.value[0]?.reports, 1);
  const [report] = reports;
  assert.ok(
    report?.role === "user" &&
      textOf(report.content).includes(
        `<review-report conversation="${reviewer}">\n## Open\n1. c.txt:1 needs a newline.`,
      ),
  );
  // Only the review conversation has the tool: the parent's own call found none.
  const results = messages(view).filter((m) => m.role === "toolResult");
  assert.ok(results[0]?.role === "toolResult" && results[0].isError);
});
