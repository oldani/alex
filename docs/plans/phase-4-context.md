# Phase 4: Context features

Goal: the composer and agent get the context features of pi: `@` file
references, pasted and dropped images, `AGENTS.md`/`CLAUDE.md` context files,
skills, prompt templates, slash commands, and project trust before
project-supplied instructions load.

Depends on: Phase 3.

## Scope

In:

- File search API and `@` autocomplete.
- Image attachments (paste, drop, picker).
- Context files section.
- Skills: discovery, prompt section, `/skill:name`, UI listing.
- Prompt templates and the `/` command menu with built-in commands.
- Project trust.
- A "Resources" panel showing what was loaded and why something wasn't.

Out: MCP, extensions/packages, compaction UI (Phase 5).

## References

- coding-agent docs: `usage.md` (Enter a prompt), `skills.md`,
  `prompt-templates.md`, `slash-commands.md`, `security.md` (project trust).
- coding-agent source:
  - `src/core/resource-loader.ts`: context file discovery (candidates
    `AGENTS.override.md`, `AGENTS.md`, `AGENTS.MD`, `CLAUDE.md`, `CLAUDE.MD`;
    global dir + cwd ancestors; worktree handling).
  - `src/core/skills.ts`: `loadSkillsFromDir`, frontmatter rules,
    `formatSkillsForPrompt`.
  - `src/core/agent-session.ts` `_expandSkillCommand`: the `<skill>` block.
  - `src/core/prompt-templates.ts`: `parseCommandArgs`, `substituteArgs`,
    `expandPromptTemplate`.
  - `src/core/system-prompt.ts`: `project_context` and `skills` sections.
  - `src/cli/file-processor.ts`: the `<file name="…">` format.
- `tui/src/autocomplete.ts`: `@` completion rules (quoting, directories).
- pi-env `listFiles` (Phase 2 env).
- Durable README: System Prompt (stable sections keep caches warm).

## Decisions for this phase

- **Port, don't depend.** Don't import `@earendil-works/pi-coding-agent`
  (it pulls in the TUI and agent-core). Copy the pure functions listed above
  into `apps/backend/src/resources/`, keep their behavior, credit the MIT
  license in a header comment, and test them against the same cases.
- **`@` references stay text, as in pi's editor.** Choosing a file inserts
  `@path/to/file` (quoted if it has spaces) into the message. The model reads
  it with its tools. Nothing is inlined. The composer shows references as
  chips but sends plain text.
- **Images are inlined** as image content (`{ type: "image", data,
mimeType }`), after the backend resizes them with Photon to the model's
  limits. Models without image input: the send button warns and the images
  are dropped with a note in the message.
- **Resource locations** (Alex never reads `~/.pi`; extra folders are an
  opt-in setting):

  | Resource         | Global                                     | Project (needs trust)                                                       |
  | ---------------- | ------------------------------------------ | --------------------------------------------------------------------------- |
  | Context files    | `<ALEX_HOME>/AGENTS.md`                    | cwd and its ancestors, up to the git root (or the home dir when not a repo) |
  | Skills           | `<ALEX_HOME>/skills/`, `~/.agents/skills/` | `.agents/skills/` in cwd and ancestors, up to the git root                  |
  | Prompt templates | `<ALEX_HOME>/prompts/`                     | `.agents/prompts/` in cwd                                                   |

  Setting `extraSkillDirs: string[]` (default `[]`) adds folders, for
  example `~/.pi/agent/skills`.

- **Project trust** gates project-level skills, templates, and context
  files. It doesn't limit tools (state this in the UI, as pi's docs do).
  Scratch conversations have no project resources. Trust is per project,
  stored in `projects.trusted` (Phase 2 column).
- **Resources are resolved when a run starts,** not cached forever: a
  per-cwd cache keyed by file mtimes, checked at most every 2 s. Edits apply
  from the next request. Sections must render identical text when nothing
  changed (prompt caching).
- **Slash commands are client-side.** The composer resolves `/…` before
  sending. Built-ins call the API; templates and skills expand on the
  backend (it has the files), through one endpoint.

## API

| Method | Path                                              | Body / response                                                                            |
| ------ | ------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| GET    | `/api/conversations/:id/files?q=&limit=`          | `{ items: { path: string, kind: "file" \| "directory" }[], truncated: boolean }`           |
| GET    | `/api/projects/:id/files?q=&limit=`               | same, before a conversation exists                                                         |
| POST   | `/api/images`                                     | multipart file → `{ data, mimeType, width, height, note? }` (resized)                      |
| GET    | `/api/resources?projectId=` or `?conversationId=` | `Resources` (below)                                                                        |
| POST   | `/api/commands/expand`                            | `{ cwd source (projectId \| conversationId), text }` → `{ text }` or 404 `unknown_command` |
| PATCH  | `/api/projects/:id`                               | add `{ trusted: boolean }`                                                                 |

```ts
export type Resources = {
  trust: "trusted" | "untrusted" | "unasked" | "not_applicable";
  contextFiles: {
    path: string;
    displayPath: string;
    scope: "global" | "project";
    bytes: number;
  }[];
  skills: {
    name: string;
    description: string;
    path: string;
    scope: "global" | "project" | "extra";
    modelInvocable: boolean;
  }[];
  templates: {
    name: string;
    description: string;
    argumentHint?: string;
    scope: "global" | "project";
  }[];
  blocked: { kind: "context" | "skill" | "template"; path: string }[]; // project resources found but not trusted
  diagnostics: { path: string; message: string }[]; // malformed SKILL.md, name collisions, …
};
```

Error codes: `unknown_command`, `untrusted_project`, `image_too_large`,
`unsupported_image`.

## Tasks

### 4.1 File search and `@` autocomplete

Backend `resources/files.ts`:

- `listFiles(cwd)` with `env.listFiles(".", { exclude: ["node_modules",
".git"], maxEntries: 50_000 }, context)`; fall back to a bounded
  recursive walk when it's missing or fails with `not_supported`.
- Cache per cwd for 10 s, refreshed in the background on request.
- Fuzzy match on the server (paths can be large): score by basename match,
  then path segments, then shorter paths. Return the top `limit` (default 20).
- Directories end with `/`.

Web: in the composer textarea, typing `@` at a word start opens a popover
(`cmdk`) with results for the text after `@`; ↑↓ to move, Enter/Tab to
insert, Esc to close. Directory selection inserts `@dir/` and keeps the
popover open (pi's behavior). Quote paths with spaces: `@"my file.ts"`.
Render inserted references as chips (a highlighted overlay over the
textarea, or a contenteditable; pick the simplest that keeps native
editing, IME, and undo working).

Tests: the matcher (backend), the `@` token parser and quoting (web).

### 4.2 Images

- Composer: paste, drop, and a file picker accept `image/png`, `jpeg`,
  `gif`, `webp`. Each upload goes to `POST /api/images` (max 20 MB in), which
  runs Photon (`createNodePhotonImages()`; reuse the instance from Phase 3)
  with the conversation model's limits (default 2000×2000, 4.5 MB base64)
  and returns the resized image.
- Thumbnails with remove buttons; a spinner while uploading; errors inline.
- `content` becomes `[{ type: "text", text }, ...images]`.
- Show user images in the transcript (Phase 3 renders them already) with a
  click-to-zoom dialog.

### 4.3 Context files

Port discovery from `resource-loader.ts` into `resources/context-files.ts`
(global file, then ancestors from the outermost to cwd, deduplicated by
realpath, override precedence as in pi). Add a `project_context` section to
`alex.core`, rendered like pi's `renderProjectContext`. Project files load
only when trusted; the global file always loads.

Tests: ordering, `AGENTS.override.md` precedence, dedupe through symlinks,
untrusted project skips project files.

### 4.4 Skills

Port `loadSkillsFromDir` and `formatSkillsForPrompt` into
`resources/skills.ts` (frontmatter validation: name rules, 1024-char
description, `disable-model-invocation`, collisions keep the first and add a
diagnostic). Add a `skills` section to `alex.core` using the read-tool
wording. `/skill:name args` expands (in `/api/commands/expand`) to pi's
block:

```text
<skill name="NAME" location="/abs/SKILL.md">
References are relative to /abs.

BODY
</skill>

ARGS
```

Tests: discovery in nested dirs, invalid frontmatter diagnostics,
collision, the expansion format, hidden skills not in the prompt but
expandable.

### 4.5 Prompt templates and the `/` menu

Port `prompt-templates.ts` (`loadPromptTemplates`, `parseCommandArgs`,
`substituteArgs`, `expandPromptTemplate`).

Composer: typing `/` at the start of the message opens the command menu:

| Command                | Action                                                  |
| ---------------------- | ------------------------------------------------------- |
| `/model [name]`        | Opens the model picker, or switches when a name matches |
| `/thinking [level]`    | Same for thinking                                       |
| `/new`                 | New conversation in the same project                    |
| `/settings`            | Opens Settings                                          |
| `/settle`              | Settles the conversation                                |
| `/rename <title>`      | Renames                                                 |
| `/skill:<name> [args]` | Expands on the backend, then sends                      |
| `/<template> [args]`   | Expands on the backend, then sends                      |

Phase 5 adds `/compact`, `/fork`, `/reset`, `/export`. Unknown commands are
sent as plain text (as pi does). Show each entry's description and argument
hint. Templates and skills come from `GET /api/resources`.

### 4.6 Project trust

- When a project conversation starts (or the new-conversation page opens a
  project) and `trusted` is null, and project resources exist, show a prompt
  above the composer: "This project includes instructions for the agent:
  AGENTS.md, 2 skills. Load them?" with Trust / Don't trust and a link to
  the list. Not choosing counts as untrusted for that message.
- Projects without project resources never ask.
- Settings → Projects lists trust per project with a toggle.

### 4.7 Resources panel

A popover from the conversation header ("3 skills · AGENTS.md") listing
`Resources`: loaded context files and skills, templates, blocked items with
a "Trust project" action, and diagnostics. This replaces pi's startup
header.

## Definition of done

- `@` autocomplete finds files in a large repo (50k files) in under 200 ms
  after the first listing, respects `.gitignore`, and inserts references the
  model then reads.
- A pasted screenshot reaches a vision model resized; a non-vision model
  warns.
- `AGENTS.md` in a trusted project shows up in the prompt; in an untrusted
  one it doesn't, and the panel says why.
- A skill in `<ALEX_HOME>/skills` is listed in the prompt; `/skill:name`
  forces it; a template expands with arguments.
- Ported functions have tests mirroring pi's behavior.
- READMEs document resource locations and trust.

## Notes

(Fill in while working.)
