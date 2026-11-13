import assert from "node:assert/strict";
import test from "node:test";
import { uuidv7 } from "@earendil-works/pi-ai";
import { workerFixture } from "../support/workers.ts";
import { ctx } from "../support/chord.ts";
import type { ReviewComment } from "../../plugins/chat/contract.ts";
test("draft comments are idempotent, text saves preserve them, and a send clears only captured IDs", {
  timeout: 20000,
}, async (t) => {
  const f = await workerFixture({ tokensPerSecond: 1000 });
  t.after(() => f.close());
  const { chat } = await f.create();
  const comment: ReviewComment = {
    id: uuidv7(),
    path: "a.ts",
    view: "diff",
    side: "deletions",
    start: 1,
    end: 2,
    quote: "old\nlines",
    text: "Please rename",
    createdAt: Date.now(),
  };
  await chat.addComment(comment, ctx);
  await chat.addComment(comment, ctx);
  assert.equal(chat.draft.value.comments.length, 1);
  await chat.saveDraft({ text: "Please fix these." }, ctx);
  assert.equal(chat.draft.value.comments.length, 1);
  await chat.updateComment({ id: comment.id, text: "Updated review" }, ctx);
  assert.equal(chat.draft.value.comments[0]?.text, "Updated review");
  const second = { ...comment, id: uuidv7(), text: "Added during send" };
  const sending = chat.send(
    {
      requestId: "review",
      content: "Please fix these.\n\nReview comments: ...",
      draft: { text: "Please fix these.", comments: [comment.id] },
    },
    ctx,
  );
  await chat.addComment(second, ctx);
  await sending;
  assert.equal(chat.draft.value.text, "");
  assert.deepEqual(
    chat.draft.value.comments.map((c) => c.id),
    [second.id],
  );
  await chat.send(
    {
      requestId: "review",
      content: "retry",
      draft: { text: "", comments: [second.id] },
    },
    ctx,
  );
  assert.deepEqual(
    chat.draft.value.comments.map((c) => c.id),
    [second.id],
  );
  await chat.removeComment({ id: second.id }, ctx);
  assert.deepEqual(chat.draft.value.comments, []);
  await assert.rejects(
    chat.addComment({ ...comment, end: 22 }, ctx),
    /20 lines/,
  );
  for (let i = 0; i < 100; i++)
    await chat.addComment({ ...comment, id: uuidv7() }, ctx);
  await assert.rejects(
    chat.addComment({ ...comment, id: uuidv7() }, ctx),
    /100 review comments/,
  );
});
