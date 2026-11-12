import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { temporaryHome } from "../support/chord.ts";
import { SCHEMA_VERSION, SearchDb } from "../../plugins/search/db.ts";
import { ftsQuery } from "../../plugins/search/query.ts";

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
const ALL = ["a"];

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
