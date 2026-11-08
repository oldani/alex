/**
 * Mirrors pi's packages/coding-agent/test/skills.test.ts, with its fixtures (MIT License, Copyright (c) 2025 Mario
 * Zechner), plus Alex's discovery layouts and the `/skill:` expansion.
 */
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { canonicalizePath } from "./context-files.js";
import {
  dedupeSkills,
  expandSkillCommand,
  formatSkillsForPrompt,
  loadSkillsFromDir,
  type Skill,
} from "./skills.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(here, "fixtures/skills");
const collisionFixturesDir = join(here, "fixtures/skills-collision");
const load = (dir: string) => loadSkillsFromDir(dir, "global", "pi");
const has = (diagnostics: { message: string }[], text: string) =>
  diagnostics.some((d) => d.message.includes(text));

function testSkill(options: Partial<Skill> & { name: string }): Skill {
  return {
    description: "A test skill.",
    filePath: `/path/${options.name}/SKILL.md`,
    baseDir: `/path/${options.name}`,
    scope: "global",
    disableModelInvocation: false,
    ...options,
  };
}
function tempDir(t: { after: (fn: () => void) => void }) {
  const dir = mkdtempSync(join(tmpdir(), "alex-skills-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function writeSkill(dir: string, frontmatter: string, body = "Body") {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "SKILL.md"), `---\n${frontmatter}\n---\n\n${body}\n`);
}

describe("loadSkillsFromDir", () => {
  it("loads a valid skill", () => {
    const { skills, diagnostics } = load(join(fixturesDir, "valid-skill"));
    assert.equal(skills.length, 1);
    assert.equal(skills[0]?.name, "valid-skill");
    assert.equal(skills[0]?.description, "A valid skill for testing purposes.");
    assert.deepEqual(diagnostics, []);
  });
  it("allows names that don't match the parent directory", () => {
    const { skills, diagnostics } = load(join(fixturesDir, "name-mismatch"));
    assert.equal(skills[0]?.name, "different-name");
    assert.ok(!has(diagnostics, "does not match parent directory"));
  });
  it("warns when the name contains invalid characters", () => {
    const { skills, diagnostics } = load(
      join(fixturesDir, "invalid-name-chars"),
    );
    assert.equal(skills.length, 1);
    assert.ok(has(diagnostics, "invalid characters"));
  });
  it("warns when the name exceeds 64 characters", () => {
    const { skills, diagnostics } = load(join(fixturesDir, "long-name"));
    assert.equal(skills.length, 1);
    assert.ok(has(diagnostics, "exceeds 64 characters"));
  });
  it("warns and skips the skill when the description is missing", () => {
    const { skills, diagnostics } = load(
      join(fixturesDir, "missing-description"),
    );
    assert.equal(skills.length, 0);
    assert.ok(has(diagnostics, "description is required"));
  });
  it("warns when the description exceeds 1024 characters", (t) => {
    const dir = join(tempDir(t), "wordy");
    writeSkill(dir, `description: ${"x".repeat(1025)}`);
    const { skills, diagnostics } = load(dir);
    assert.equal(skills.length, 1);
    assert.ok(has(diagnostics, "description exceeds 1024 characters (1025)"));
  });
  it("ignores unknown frontmatter fields", () => {
    const { skills, diagnostics } = load(join(fixturesDir, "unknown-field"));
    assert.equal(skills.length, 1);
    assert.deepEqual(diagnostics, []);
  });
  it("loads nested skills recursively", () => {
    const { skills, diagnostics } = load(join(fixturesDir, "nested"));
    assert.deepEqual(
      skills.map((s) => s.name),
      ["child-skill"],
    );
    assert.deepEqual(diagnostics, []);
  });
  it("prefers a directory's root SKILL.md over nested SKILL.md files", () => {
    const { skills, diagnostics } = load(
      join(fixturesDir, "root-skill-preferred"),
    );
    assert.equal(skills.length, 1);
    assert.equal(skills[0]?.name, "root-skill-preferred");
    assert.equal(skills[0]?.description, "Root skill should win.");
    assert.deepEqual(diagnostics, []);
  });
  it("skips SKILL.md without frontmatter", () => {
    const { skills, diagnostics } = load(join(fixturesDir, "no-frontmatter"));
    assert.equal(skills.length, 0);
    assert.ok(has(diagnostics, "description is required"));
  });
  it("warns and skips the skill when YAML frontmatter is invalid", () => {
    const { skills, diagnostics } = load(join(fixturesDir, "invalid-yaml"));
    assert.equal(skills.length, 0);
    assert.ok(has(diagnostics, "at line"));
  });
  it("preserves multiline descriptions from YAML", () => {
    const { skills, diagnostics } = load(
      join(fixturesDir, "multiline-description"),
    );
    assert.ok(skills[0]?.description.includes("\n"));
    assert.ok(
      skills[0]?.description.includes("This is a multiline description."),
    );
    assert.deepEqual(diagnostics, []);
  });
  it("warns when the name contains consecutive hyphens", () => {
    const { skills, diagnostics } = load(
      join(fixturesDir, "consecutive-hyphens"),
    );
    assert.equal(skills.length, 1);
    assert.ok(has(diagnostics, "consecutive hyphens"));
  });
  it("loads every described skill of the fixture directory", () => {
    assert.ok(load(fixturesDir).skills.length >= 6);
  });
  it("returns nothing for a missing directory", () => {
    assert.deepEqual(load("/non/existent/path"), {
      skills: [],
      diagnostics: [],
    });
  });
  it("reads disable-model-invocation", () => {
    const { skills, diagnostics } = load(
      join(fixturesDir, "disable-model-invocation"),
    );
    assert.equal(skills[0]?.disableModelInvocation, true);
    assert.deepEqual(diagnostics, []);
    assert.equal(
      load(join(fixturesDir, "valid-skill")).skills[0]?.disableModelInvocation,
      false,
    );
  });
  it("follows the pi and Agent Skills layouts for loose markdown files", (t) => {
    const root = tempDir(t);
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
});

describe("formatSkillsForPrompt", () => {
  it("returns an empty string for no skills", () => {
    assert.equal(formatSkillsForPrompt([]), "");
  });
  it("formats skills as XML after the read-tool intro", () => {
    const result = formatSkillsForPrompt([testSkill({ name: "test-skill" })]);
    assert.equal(
      result,
      [
        "The following skills provide specialized instructions for specific tasks.",
        "Use the read tool to load a skill's file when the task matches its description.",
        "Resolve relative paths against the skill's directory (parent of SKILL.md). Use absolute paths in tool calls.",
        "",
        "<available_skills>",
        "  <skill>",
        "    <name>test-skill</name>",
        "    <description>A test skill.</description>",
        "    <location>/path/test-skill/SKILL.md</location>",
        "  </skill>",
        "</available_skills>",
      ].join("\n"),
    );
  });
  it("names bash, or no tool, when read isn't offered", () => {
    const skills = [testSkill({ name: "a" })];
    assert.ok(
      formatSkillsForPrompt(skills, "bash").includes("Use bash to load"),
    );
    assert.ok(
      formatSkillsForPrompt(skills, "indirect").includes(
        "\nLoad a skill's file",
      ),
    );
  });
  it("escapes XML special characters", () => {
    const result = formatSkillsForPrompt([
      testSkill({
        name: "a",
        description: 'A skill with <special> & "characters".',
      }),
    ]);
    assert.ok(result.includes("&lt;special&gt; &amp; &quot;characters&quot;"));
  });
  it("leaves out skills with disableModelInvocation", () => {
    const result = formatSkillsForPrompt([
      testSkill({ name: "visible-skill" }),
      testSkill({ name: "hidden-skill", disableModelInvocation: true }),
    ]);
    assert.ok(result.includes("<name>visible-skill</name>"));
    assert.ok(!result.includes("hidden-skill"));
    assert.equal(
      formatSkillsForPrompt([
        testSkill({ name: "h", disableModelInvocation: true }),
      ]),
      "",
    );
  });
});

describe("dedupeSkills", () => {
  it("keeps the first skill of a name and reports the collision", () => {
    const first = load(join(collisionFixturesDir, "first")).skills;
    const second = load(join(collisionFixturesDir, "second")).skills;
    const { skills, diagnostics } = dedupeSkills(
      [...first, ...second],
      canonicalizePath,
    );
    assert.equal(skills.length, 1);
    assert.equal(skills[0]?.description, "First calendar skill.");
    assert.equal(diagnostics.length, 1);
    assert.ok(diagnostics[0]?.message.includes('name "calendar" collision'));
    assert.equal(diagnostics[0]?.path, second[0]?.filePath);
  });
  it("skips the same file reached through a symlink without a diagnostic", (t) => {
    const root = tempDir(t);
    writeSkill(join(root, "real", "linked"), "description: Linked.");
    mkdirSync(join(root, "other"));
    symlinkSync(join(root, "real", "linked"), join(root, "other", "linked"));
    const all = [
      ...load(join(root, "real")).skills,
      ...load(join(root, "other")).skills,
    ];
    assert.equal(all.length, 2);
    const { skills, diagnostics } = dedupeSkills(all, canonicalizePath);
    assert.equal(skills.length, 1);
    assert.deepEqual(diagnostics, []);
  });
});

describe("expandSkillCommand", () => {
  it("expands to pi's skill block followed by the arguments", (t) => {
    const dir = join(tempDir(t), "review");
    writeSkill(
      dir,
      "description: Review code.\ndisable-model-invocation: true",
      "Read the diff.",
    );
    const { skills } = load(dir);
    const file = join(dir, "SKILL.md");
    assert.equal(
      expandSkillCommand("/skill:review src/a.ts carefully", skills),
      `<skill name="review" location="${file}">\nReferences are relative to ${dir}.\n\nRead the diff.\n</skill>\n\nsrc/a.ts carefully`,
    );
    assert.equal(
      expandSkillCommand("/skill:review", skills),
      `<skill name="review" location="${file}">\nReferences are relative to ${dir}.\n\nRead the diff.\n</skill>`,
    );
  });
  it("leaves unknown skills and other text alone", () => {
    assert.equal(expandSkillCommand("/skill:missing", []), undefined);
    assert.equal(expandSkillCommand("/review", []), undefined);
  });
});
