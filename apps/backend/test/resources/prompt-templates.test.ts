import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { loadTemplatesFromDir } from "../../plugins/resources/prompt-templates.ts";

test("templates read description and argument-hint, fall back to the first line, and skip non-markdown", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "alex-prompts-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    join(dir, "pr.md"),
    '---\ndescription: Review PRs\nargument-hint: "<PR-URL>"\n---\nReview: $@',
  );
  writeFileSync(join(dir, "plain.md"), "Do something");
  writeFileSync(join(dir, "notes.txt"), "not a template");
  const { templates, diagnostics } = loadTemplatesFromDir(dir, "project");
  assert.deepEqual(diagnostics, []);
  const byName = new Map(templates.map((tpl) => [tpl.name, tpl]));
  assert.deepEqual([...byName.keys()].sort(), ["plain", "pr"]);
  assert.equal(byName.get("pr")?.argumentHint, "<PR-URL>");
  assert.equal(byName.get("pr")?.description, "Review PRs");
  assert.equal(byName.get("pr")?.content, "Review: $@");
  assert.equal(byName.get("plain")?.description, "Do something");
});
