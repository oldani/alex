# Phase 5: Parity and beyond

Goal: close the remaining gaps with pi and add what a web UI makes
possible. Unlike Phases 0–4, this phase is a set of independent work
packages. Pick them in the order below unless priorities change; each has
its own definition of done.

Depends on: Phase 4.

## Order

| #    | Package                                   | Why this position                                |
| ---- | ----------------------------------------- | ------------------------------------------------ |
| 5.1  | Compaction                                | Long conversations break without it              |
| 5.2  | Settings → General                        | Exposes durable settings users expect from pi    |
| 5.3  | Fork, branch view, reset                  | pi's `/tree`, `/fork`, `/new` with handoff       |
| 5.4  | Export                                    | pi's `/export`                                   |
| 5.5  | Tool approvals                            | Safety for unattended use; web UI does it better |
| 5.6  | MCP servers                               | Large tool ecosystems                            |
| 5.7  | Codemode and tool search                  | Pairs with MCP                                   |
| 5.8  | Subagents                                 | Delegation                                       |
| 5.9  | Plan mode, tests after edits, turn limits | Workflow extensions from durable's examples      |
| 5.10 | Git checkout and worktrees                | Parallel conversations in one repo               |
| 5.11 | Integrated terminal                       | Web-only advantage                               |
| 5.12 | Remote SSH workspaces                     | pi-env's main feature                            |
| 5.13 | Credentials in the OS keychain            | Hardening                                        |

## Shared rules

- Each package starts by reading the durable example or package README
  listed, and checks the installed API.
- Each adds its own error codes, settings, and socket topics to
  `@alex/protocol`, and its own tests (faux provider for anything
  model-driven).
- New durable extensions live in `apps/backend/src/agent/extensions/`, one
  file each, installed in `agent/registry.ts`. Per-conversation
  enablement uses `configure({ extensions: { add / remove } })`.

---

## 5.1 Compaction

References: durable README → Compaction; example `24-compaction.ts`;
`live.ts` (`CompactionStatus`, `CompactionFailure`); entry kind
`pi.compaction`; coding-agent `docs/compaction.md`.

- Turn on automatic compaction with pi's defaults (`reserveTokens: 16384`,
  `keepRecentTokens: 20000`); expose them in 5.2.
- `POST /api/conversations/:id/compact { instructions? }` →
  `conversation.compact(instructions)`; `/compact [instructions]` in the
  command menu.
- View: a `pi.compaction` entry renders as a divider "Earlier messages
  summarized" with the summary expandable; entries before its `head` are
  dimmed ("not in the model's context").
- Live: `pi.live.compactions` shows "Summarizing…" (with retry backoff);
  `compactionFailure` shows a banner with Retry.
- Esc during a manual compaction cancels it (abort).
- Footer context bar resets after compaction.

Done: a long faux conversation compacts automatically and manually, the UI
shows both, and an overflow error triggers compaction and a retry.

## 5.2 Settings → General

References: durable README → Settings; `HarnessSettings` in
`durable/src/harness/types.ts`; coding-agent `docs/settings.md`.

Settings (all in the `settings` table, read live by the harness getters):
retry `maxRetries`, `toolExecution` (`parallel` | `sequential`),
`steeringMode` and `followUpMode` (`one` | `all`), compaction fields,
`afterFailedRun` (`wait` | `continue` | `withdraw`), default `maxTurns`,
show thinking, expand tool output, theme (move from localStorage).

UI: grouped form with descriptions in plain words, each field saved on
change with inline errors. A per-conversation override for `maxTurns` and
compaction lives in the conversation menu (`configure()`).

Done: every setting changes behavior without a restart (tested for retry,
tool execution, and steering mode).

## 5.3 Fork, branch view, reset

References: durable README → More Conversations and Forks, Reset and
Handoff; example `02-forks.ts`; coding-agent `docs/sessions.md` (tree,
fork, clone).

- Fork from any user message or answer: `conversation.fork(entryId, {
ownership: ownerless, init })`. The Alex doc of the fork copies the
  parent's (`fork: "current"`), then `init` sets a new title "Fork of …",
  `createdAt`, and clears `settled`.
- Forks share the parent's cwd. A scratch folder is removed only when no
  live conversation in the index uses it as cwd (count by path), so
  deleting the parent of a scratch fork keeps the folder.
- Branch view: a "Branches" panel listing forks of a conversation and its
  parent, built from `ConversationRecord.parent` (index it in Phase 0's
  in-memory index).
- `/reset [handoff]` → `conversation.reset(handoff)`; view renders a reset
  divider. `/new` with the current context summarized is a fork + reset
  with a handoff note written by the model (later).

Done: fork from the middle of a conversation, continue both independently,
navigate between them, reset with a handoff.

## 5.4 Export

References: coding-agent `src/core/export-html/`, `session-export.ts`.

- `GET /api/conversations/:id/export?format=jsonl` streams every entry
  (`conversation.entries` paged) as JSONL.
- `format=html`: a single self-contained HTML file rendering the
  transcript (reuse the web renderers through a small SSR entry, or port
  pi's template).
- `/export` in the command menu; a menu item in the header.
- Exports never include credentials (they live in `alex.sqlite`) and say so.

## 5.5 Tool approvals

References: durable README → Hooks (`beforeTool`), Busy Conversations
(`submit(tx, draft)`); `ToolTask` hooks.

- Setting `approvals`: `off` (default, as pi) | `writes` (edit, write,
  bash) | `all`, plus per-project overrides and an allowlist of bash command
  prefixes.
- Don't wait in `beforeTool`. It may return a promise, but it runs before
  the call's intent is committed, so a wait there doesn't survive a
  restart.
- Implement approvals as an `alex.approvals` extension that wraps the
  gated tools (`wrapTool`). The wrapper's `execute`:
  1. Commits a pending-approval entry in a conversation doc
     (`alex.approvals`: call id, tool, args summary, requested at).
  2. Waits for that entry's decision with `harness.watchDoc` inside the
     tool, honoring the abort context.
  3. On approve, calls the wrapped tool; on deny, returns an error result
     "Denied by the user" (with the user's note, if any).
     The wrapper is `replay: "safe"` only while waiting (it hasn't run the
     wrapped tool yet); record the decision before calling the tool so a
     restart after approval doesn't ask again, and keep the wrapped tool's own
     replay policy for the execution.
- Spike this first on a faux `bash` call with a restart while pending;
  if durable gains a native approval mechanism, use it instead.
- UI: a card in the transcript for each pending call with the command or
  diff, Approve / Deny / Always allow this command; a sidebar badge for
  conversations waiting on approval; notifications (5.11-adjacent: Web
  Notifications when the tab is hidden).

## 5.6 MCP servers

References: `@earendil-works/pi-mcp` README (`McpClient`,
`StdioTransport`, `StreamableHttpTransport`, `PipeTransport`,
`createMcpToolName`, `normalizeMcpInputSchema`); pi-env `openProcess`;
coding-agent `docs/mcp.md`, `src/core/mcp-servers.ts`.

- `mcp_servers` table in `alex.sqlite`: name, transport (`stdio` with
  command/args/env, or `http` with url/headers), scope (global or project),
  enabled.
- One client per server, started on first use, through `openProcess` +
  `PipeTransport` for stdio so it runs in the conversation's environment.
- Each MCP tool becomes a durable tool named `mcp__<server>__<tool>`,
  `deferred: true` when a server has more than 20 tools (pair with 5.7).
- Settings → MCP: add, edit, enable, test connection, see tools and errors.
  Project-scoped servers need project trust (Phase 4).
- Secrets in server env and headers are stored like credentials (never
  returned to the browser).

## 5.7 Codemode and tool search

References: durable README → Code Mode, Who may call a tool;
`@earendil-works/pi-durable/codemode`, `/tool-search`; coding-agent
`docs/codemode.md`.

- Setting `codemode: off | on`. On: install `createCodemodeExtension({
sandbox: new CodemodeSandbox({ memoryLimitBytes }) })` and set
  `modelTools` so the model gets `codemode` (and `tool_search` when MCP
  tools are deferred).
- Render `codemode` calls: the script with syntax highlighting, nested
  calls from `pi.live.nestedTools` as a tree, and the output.

## 5.8 Subagents

References: durable examples `21-subagent-foreground.ts`,
`22-subagent-background.ts`; README → Abort and Subagents.

- Port example 21 as `alex.subagent` (foreground). The tool's `details`
  carries the child's `conversationId`; the UI renders the child transcript
  nested under the call (subscribe to the child's view).
- Then example 22 (background subagents) with a panel listing them.
- Child conversations have no Alex doc; the index skips them (Phase 0).

## 5.9 Plan mode, tests after edits, turn limits

References: examples `26-plan-mode.ts`, `32-tests-after-edits.ts`,
`33-turn-limit-and-continue.ts`.

- Plan mode: a per-conversation toggle in the composer that switches to a
  read-only tool set and plan instructions (`configure`), with "Execute
  plan" to switch back and continue.
- Tests after edits: per-project setting with the test command; an
  `afterRun` hook runs it after runs that edited files and posts failures as
  a follow-up (cap the loop at 3).
- Turn limit: per-conversation `maxTurns` with "Continue" (already rendered
  by Phase 3's failure banner).

## 5.10 Git checkout and worktrees

- Before the first message: switch branch (`git switch`), refusing when
  dirty with a clear message.
- Option "Work in a new worktree": `git worktree add
<ALEX_HOME>/worktrees/<uuid> -b alex/<slug>`; the conversation's cwd is
  the worktree; deleting the conversation offers to remove the worktree
  (never deletes unmerged work silently).
- Show the branch and a diff summary of the conversation's changes in the
  header.

## 5.11 Integrated terminal

References: pi-env `openTerminal` (not on Windows).

- A terminal panel per conversation in its cwd, over the WebSocket
  (binary frames), rendered with xterm.js. Resizing, exit code, restart.
- Also: `!command` in the composer runs a shell command in the cwd and
  inserts its output into the message (pi's `!` prefix).

## 5.12 Remote SSH workspaces

References: pi-env README (`scanHostKey`, `acceptHostKey`,
`sshConnection`, `RemoteExecutionEnv`, `listFiles`).

- `hosts` table: name, host, user, port, known-hosts alias.
- Add-host flow: scan the host key, show the fingerprint, the user accepts.
- Projects gain `hostId`; `env` builds `RemoteExecutionEnv` for them. The
  folder browser and `@` search work over the remote env.
- Connection status in the UI; lazy connect with retries.

## 5.13 Credentials in the OS keychain

- Optional setting: store credential secrets in the macOS Keychain /
  libsecret / Windows Credential Manager (`@napi-rs/keyring` or similar),
  keeping only a reference in `credentials.value`.
- Migration in both directions, tested; fall back to the table when the
  keychain is unavailable.

## Notes

(Fill in while working, per package.)
