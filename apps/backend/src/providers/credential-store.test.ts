import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openAlexDb } from "../db/alex-db.js";
import { SqliteCredentialStore } from "./credential-store.js";

test("credentials serialize per provider, run independently, abort safely, and survive restart", async () => {
  const home = await mkdtemp(join(tmpdir(), "alex-credentials-"));
  let db = await openAlexDb(home);
  try {
    const warnings: string[] = [];
    const changes: string[] = [];
    let store = new SqliteCredentialStore(db, {
      onCorrupt: (id) => warnings.push(id),
      onChange: (id) => changes.push(id),
    });
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = store.modify("a", async () => {
      await gate;
      return { type: "api_key", key: "first" };
    });
    const second = store.modify("a", async (current) => {
      assert.deepEqual(current, { type: "api_key", key: "first" });
      return { type: "api_key", key: "second" };
    });
    await store.modify("b", async () => ({ type: "api_key", key: "parallel" }));
    release();
    await Promise.all([first, second]);
    const controller = new AbortController();
    await assert.rejects(
      store.modify(
        "a",
        async () => {
          controller.abort();
          return { type: "api_key", key: "aborted" };
        },
        { signal: controller.signal },
      ),
    );
    assert.deepEqual(await store.read("a"), { type: "api_key", key: "second" });
    await db.run(
      "INSERT INTO credentials VALUES (?, ?, ?, ?)",
      "bad",
      "oauth",
      "{broken",
      0,
    );
    assert.equal(await store.read("bad"), undefined);
    assert.deepEqual(warnings, ["bad"]);
    assert.deepEqual(changes, ["b", "a", "a"]);
    await db.close();
    db = await openAlexDb(home);
    store = new SqliteCredentialStore(db);
    assert.deepEqual(await store.read("a"), { type: "api_key", key: "second" });
    const deleted: string[] = [];
    store = new SqliteCredentialStore(db, {
      onChange: (id) => deleted.push(id),
    });
    await store.delete("a");
    await store.delete("a");
    assert.equal(await store.read("a"), undefined);
    assert.deepEqual(deleted, ["a"]);
  } finally {
    await db.close();
    await rm(home, { recursive: true, force: true });
  }
});
