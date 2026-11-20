import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { sourceHash } from "#plugins/voice/build.ts";
import { temporaryHome } from "#support/chord.ts";

test("the voice helper hash covers sources and the lockfile, but not .build", async (t) => {
  const { home, close } = await temporaryHome();
  t.after(close);
  await mkdir(join(home, "Sources/AlexVoice"), { recursive: true });
  await writeFile(join(home, "Package.swift"), "package");
  await writeFile(join(home, "Package.resolved"), "resolved");
  const swift = join(home, "Sources/AlexVoice/Session.swift");
  await writeFile(swift, "source");
  const before = await sourceHash(home);
  assert.match(before, /^[0-9a-f]{16}$/);
  await mkdir(join(home, ".build"));
  await writeFile(join(home, ".build", "alex-voice"), "binary");
  assert.equal(await sourceHash(home), before);
  await writeFile(swift, "updated source");
  const changed = await sourceHash(home);
  assert.notEqual(changed, before);
  await writeFile(join(home, "Package.resolved"), "new lock");
  assert.notEqual(await sourceHash(home), changed);
});
