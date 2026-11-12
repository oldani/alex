import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createResourceLoader } from "../../plugins/resources/loader.ts";

function setup(t: { after: (fn: () => void) => void }) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "alex-resources-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const alexHome = join(root, "alex");
  const userHome = join(root, "home");
  const repo = join(root, "repo");
  mkdirSync(join(repo, ".git"), { recursive: true });
  writeFileSync(join(repo, ".git", "HEAD"), "ref: refs/heads/main\n");
  mkdirSync(alexHome);
  mkdirSync(userHome);
  return { root, alexHome, userHome, repo };
}
function skill(dir: string, name: string, description: string, extra = "") {
  mkdirSync(join(dir, name), { recursive: true });
  writeFileSync(
    join(dir, name, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${description}\n${extra}---\nBody of ${name}\n`,
  );
}

describe("createResourceLoader", () => {
  it("finds skills and templates in Alex's global and project locations", (t) => {
    const { root, alexHome, userHome, repo } = setup(t);
    const nested = join(repo, "packages", "app");
    mkdirSync(nested, { recursive: true });
    skill(join(alexHome, "skills"), "global-one", "Global skill.");
    skill(join(userHome, ".agents", "skills"), "shared", "From ~/.agents.");
    skill(join(repo, ".agents", "skills"), "repo-skill", "Repo skill.");
    skill(join(nested, ".agents", "skills"), "app-skill", "App skill.");
    // Above the git root: not a project skill.
    skill(join(root, ".agents", "skills"), "outside", "Outside the repo.");
    mkdirSync(join(alexHome, "prompts"));
    writeFileSync(join(alexHome, "prompts", "review.md"), "Global review $1");
    mkdirSync(join(nested, ".agents", "prompts"), { recursive: true });
    writeFileSync(
      join(nested, ".agents", "prompts", "review.md"),
      "---\ndescription: Project review\nargument-hint: <file>\n---\nProject review $1",
    );
    const loader = createResourceLoader({ alexHome, userHome });
    const resources = loader.describe(nested);
    assert.deepEqual(
      resources.skills.map((s) => [s.name, s.scope]),
      [
        ["app-skill", "project"],
        ["repo-skill", "project"],
        ["global-one", "global"],
        ["shared", "global"],
      ],
    );
    assert.deepEqual(resources.templates, [
      {
        name: "review",
        description: "Project review",
        argumentHint: "<file>",
        scope: "project",
      },
    ]);
    assert.equal(resources.diagnostics.length, 1);
    assert.match(resources.diagnostics[0]?.message ?? "", /collision/);
    assert.equal(loader.expand(nested, "/review a.ts"), "Project review a.ts");
    assert.equal(loader.expand(nested, "/missing"), undefined);
    // Scratch: global resources only.
    const scratch = loader.describe(null);
    assert.deepEqual(
      scratch.skills.map((s) => s.name),
      ["global-one", "shared"],
    );
    assert.equal(loader.expand(null, "/review a.ts"), "Global review a.ts");
  });

  it("expands hidden skills that the prompt leaves out", (t) => {
    const { alexHome, userHome, repo } = setup(t);
    skill(
      join(alexHome, "skills"),
      "manual",
      "Manual only.",
      "disable-model-invocation: true\n",
    );
    const loader = createResourceLoader({ alexHome, userHome });
    const listed = loader.describe(repo).skills;
    assert.deepEqual(listed[0]?.modelInvocable, false);
    assert.match(
      loader.expand(repo, "/skill:manual go") ?? "",
      /^<skill name="manual" location="[^"]+SKILL\.md">\nReferences are relative to .+\n\nBody of manual\n<\/skill>\n\ngo$/,
    );
  });

  it("reuses a load until a file it read changes", (t) => {
    const { alexHome, userHome, repo } = setup(t);
    writeFileSync(join(repo, "AGENTS.md"), "one");
    const loader = createResourceLoader({
      alexHome,
      userHome,
      checkIntervalMs: 0,
    });
    const first = loader.load(repo);
    assert.equal(loader.load(repo), first);
    writeFileSync(join(repo, "AGENTS.md"), "two!");
    utimesSync(
      join(repo, "AGENTS.md"),
      new Date(),
      new Date(Date.now() + 5000),
    );
    const second = loader.load(repo);
    assert.notEqual(second, first);
    assert.equal(second.contextFiles.at(-1)?.content, "two!");
    // A new file in a folder it looked at counts too.
    skill(join(alexHome, "skills"), "added", "Added later.");
    assert.deepEqual(
      loader.load(repo).skills.map((s) => s.name),
      ["added"],
    );
  });

  it("checks files at most once per interval", (t) => {
    const { alexHome, userHome, repo } = setup(t);
    const loader = createResourceLoader({
      alexHome,
      userHome,
      checkIntervalMs: 60_000,
    });
    const first = loader.load(repo);
    writeFileSync(join(repo, "AGENTS.md"), "new");
    assert.equal(loader.load(repo), first);
  });
});
