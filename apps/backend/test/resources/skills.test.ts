import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { loadSkillsFromDir } from "../../plugins/resources/skills.ts";

function writeSkill(dir: string, frontmatter: string) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "SKILL.md"), `---\n${frontmatter}\n---\n\nBody\n`);
}

test("skills follow the pi and Agent Skills layouts for loose markdown files", (t) => {
  const root = mkdtempSync(join(tmpdir(), "alex-skills-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(
    join(root, "loose.md"),
    "---\ndescription: Loose root file.\n---\nBody",
  );
  mkdirSync(join(root, "group"));
  writeFileSync(
    join(root, "group", "nested.md"),
    "---\ndescription: Nested file.\n---\nBody",
  );
  writeFileSync(
    join(root, "group", "plain.md"),
    "No frontmatter, not a skill.",
  );
  mkdirSync(join(root, ".hidden"));
  writeSkill(join(root, ".hidden", "secret"), "description: Hidden.");
  mkdirSync(join(root, "node_modules"));
  writeSkill(join(root, "node_modules", "dep"), "description: Dependency.");
  writeSkill(join(root, "ignored"), "description: Ignored.");
  writeFileSync(join(root, ".gitignore"), "ignored/\n");
  const names = (layout: "pi" | "agents") =>
    loadSkillsFromDir(root, "global", layout)
      .skills.map((s) => s.name)
      .sort();
  assert.deepEqual(names("pi"), [root.split("/").at(-1)]);
  assert.deepEqual(names("agents"), ["group"]);
});
