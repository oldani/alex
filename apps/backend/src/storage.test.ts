import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { int, obj, str } from "@earendil-works/pi-schema";
import { openAlexDb } from "./db/alex-db.js";
import { createMetaStore } from "./settings/meta.js";
import { createSettingsStore, defineSetting } from "./settings/settings.js";
import { isLoopback, prepareHome, readConfig } from "./config.js";

test("fresh migrations, existing migrations, meta and validated settings cache", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "alex-db-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  let db = await openAlexDb(home);
  const level = defineSetting("level", int({ minimum: 1 }), 2);
  const object = defineSetting("object", obj({ name: str() }), {
    name: "default",
  });
  const settings = await createSettingsStore(db, [level, object]);
  assert.equal(settings.get(level), 2);
  let notifications = 0;
  settings.subscribe(() => notifications++);
  await assert.rejects(settings.set(level, 0), /Invalid setting/);
  assert.equal(settings.get(level), 2);
  await settings.set(level, 3);
  assert.equal(settings.get(level), 3);
  assert.equal(notifications, 1);
  const input = { name: "kept" };
  await settings.set(object, input);
  input.name = "changed";
  assert.equal(settings.get(object).name, "kept");
  settings.get(object).name = "also changed";
  assert.equal(settings.get(object).name, "kept");
  await createMetaStore(db).setMeta("device", "abc");
  await db.run("INSERT INTO settings VALUES ('future', 'true', 0)");
  await db.run("UPDATE settings SET value = '\"bad\"' WHERE key = 'object'");
  await db.close();
  db = await openAlexDb(home);
  t.after(() => db.close());
  assert.equal(await createMetaStore(db).getMeta("device"), "abc");
  const warnings: string[] = [];
  const restored = await createSettingsStore(db, [level, object], (m) =>
    warnings.push(m),
  );
  assert.equal(restored.get(level), 3);
  assert.equal(warnings.filter((m) => m.includes("future")).length, 1);
  // An invalid stored value falls back to the default instead of stopping startup.
  assert.equal(restored.get(object).name, "default");
  assert.ok(warnings.some((m) => m.includes("invalid stored setting")));
  assert.equal((await stat(join(home, "alex.sqlite"))).mode & 0o777, 0o600);
});

test("configuration rejects invalid values and prepares a private home", async (t) => {
  assert.equal(readConfig({}).host, "127.0.0.1");
  assert.equal(readConfig({ HOST: "::1" }).host, "::1");
  assert.ok(isLoopback("::1") && isLoopback("localhost"));
  assert.ok(!isLoopback("0.0.0.0"));
  assert.throws(() => readConfig({ ALEX_HOME: "" }), /ALEX_HOME/);
  assert.equal(readConfig({}).port, 3000);
  assert.throws(() => readConfig({ ALEX_WEB_DIST: "" }), /ALEX_WEB_DIST/);
  for (const value of ["0", "nan", "1.5", "65536", ""])
    assert.throws(() => readConfig({ PORT: value }), /PORT/);
  for (const value of [
    "https://pc.ts.net",
    "pc.ts.net:3000",
    "pc.ts.net:80",
    "pc.ts.net/path",
    "",
  ]) {
    assert.throws(() => readConfig({ ALEX_ALLOWED_HOSTS: value }));
  }
  assert.deepEqual(
    readConfig({ ALEX_ALLOWED_HOSTS: "PC.ts.net, localhost" }).allowedHosts,
    ["pc.ts.net", "localhost"],
  );
  const parent = await mkdtemp(join(tmpdir(), "alex-home-"));
  t.after(() => rm(parent, { recursive: true, force: true }));
  await prepareHome(join(parent, "home"), () => {});
  assert.equal((await stat(join(parent, "home"))).mode & 0o777, 0o700);
});
