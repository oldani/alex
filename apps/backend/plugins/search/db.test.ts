import assert from "node:assert/strict";
import test from "node:test";
import { statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { temporaryHome } from "../../src/testing/chord.ts";
import { MARK_END, MARK_START, SCHEMA_VERSION, SearchDb } from "./db.ts";
import { ftsQuery } from "./query.ts";

const message = (
  entryId: number,
  text: string,
  role: "user" | "assistant" = "assistant",
) => ({
  entryId,
  role,
  timestamp: entryId,
  text,
});
const match = (query: string) => ftsQuery(query) ?? "";
const ALL = ["a", "b"];

async function open(t: test.TestContext) {
  const temp = await temporaryHome();
  const path = join(temp.home, "search.sqlite");
  const db = new SearchDb(path);
  let closed = false;
  t.after(async () => {
    if (!closed) db.close();
    await temp.close();
  });
  const close = () => {
    closed = true;
    db.close();
  };
  return { db, path, close };
}

test("indexing is idempotent by entry and the cursor never moves back", async (t) => {
  const { db, path } = await open(t);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  const epoch = db.epoch;
  assert.ok(db.index("a", epoch, [message(1, "the walrus sings")], 0));
  assert.ok(db.index("a", epoch, [message(1, "the walrus sings")], 4));
  db.index("a", epoch, [], 2);
  assert.equal(db.cursor("a"), 4);
  assert.equal(db.messages(match("walrus"), ALL).hits.length, 1);
});

test("a batch of an older epoch is refused after a clear", async (t) => {
  const { db } = await open(t);
  const old = db.epoch;
  db.index("a", old, [message(1, "walrus")], 1);
  db.clear();
  assert.notEqual(db.epoch, old);
  assert.equal(db.index("a", old, [message(2, "walrus")], 9), false);
  assert.equal(db.cursor("a"), 0);
  assert.equal(db.messages(match("walrus"), ALL).hits.length, 0);
});

test("forget removes a conversation's rows from the full-text index", async (t) => {
  const { db } = await open(t);
  db.index("a", db.epoch, [message(1, "walrus one")], 1);
  db.index("b", db.epoch, [message(1, "walrus two")], 1);
  db.forget("a");
  assert.equal(db.cursor("a"), 0);
  assert.deepEqual(
    db.messages(match("walrus"), ALL).hits.map((hit) => hit.conversation),
    ["b"],
  );
});

test("snippets mark matches and ranking prefers the better match", async (t) => {
  const { db } = await open(t);
  db.index(
    "a",
    db.epoch,
    [
      message(1, `walrus ${"filler ".repeat(60)}end`),
      message(2, "walrus walrus walrus"),
      message(3, "nothing here", "user"),
    ],
    3,
  );
  const { hits, more } = db.messages(match("walrus"), ALL);
  assert.equal(more, false);
  assert.deepEqual(
    hits.map((hit) => hit.entryId),
    [2, 1],
  );
  assert.ok(hits[0]?.snippet.includes(`${MARK_START}walrus${MARK_END}`));
  assert.ok((hits[1]?.snippet.length ?? 0) < 200);
  const limited = db.messages(match("walrus"), ALL, 1);
  assert.equal(limited.hits.length, 1);
  assert.equal(limited.more, true);
});

test("a schema version change drops the index", async (t) => {
  const { db, path, close } = await open(t);
  db.index("a", db.epoch, [message(1, "walrus")], 1);
  close();
  const raw = new DatabaseSync(path);
  raw.exec(`PRAGMA user_version=${SCHEMA_VERSION + 1}`);
  raw.close();
  const reopened = new SearchDb(path);
  try {
    assert.equal(reopened.cursor("a"), 0);
    assert.equal(reopened.messages(match("walrus"), ALL).hits.length, 0);
  } finally {
    reopened.close();
  }
});

test("the conversation scope applies before the limit", async (t) => {
  const { db } = await open(t);
  // Many better matches elsewhere; one weaker match in scope.
  for (let i = 1; i <= 50; i++)
    db.index(`other-${i}`, db.epoch, [message(1, "walrus walrus walrus")], 1);
  db.index("mine", db.epoch, [message(1, `walrus ${"filler ".repeat(40)}`)], 1);
  const scoped = db.messages(match("walrus"), ["mine"], 40);
  assert.deepEqual(
    scoped.hits.map((hit) => hit.conversation),
    ["mine"],
  );
  assert.equal(scoped.more, false);
  const others = Array.from({ length: 50 }, (_, i) => `other-${i + 1}`);
  assert.equal(db.messages(match("walrus"), others, 40).more, true);
});
