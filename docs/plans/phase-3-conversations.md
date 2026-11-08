# Phase 3: Composer and conversations

Goal: the core loop. A user starts a conversation in a project or scratch
folder, the agent works with read/write/edit/bash, answers stream in, tool
calls render as they run, and the user can steer, queue follow-ups, stop,
continue after a failure, switch model and thinking, rename, settle, and
delete. Conversations survive restarts. After this phase no mock code is
left.

Depends on: Phases 1 and 2.

## Scope

In:

- Registry: `CodingTools` + `alex.core` system prompt extension.
- Conversation API: create, submit, abort, continue, configure, rename,
  settle, delete, list, page entries.
- Conversation view over the socket with `ConversationTranscript`.
- Message and tool renderers; streaming; inbox; run failures; usage footer.
- Sidebar list, routes, shortcuts on real data.
- The threads → conversations rename. Delete every remaining mock.

Out: `@` files, image attachments, skills, context files, slash commands
(Phase 4); compaction UI, forks, approvals (Phase 5).

## References

- Durable README: Concepts, Tools, System Prompt, Per-Conversation Agent,
  Settings, Watching a Conversation, Busy Conversations, Abort, Usage.
- Durable examples: `13-chat.ts`, `19-inbox.ts`, `20-late-join.ts`,
  `25-coding-agent.ts`, `31-transcript.ts`, `33-turn-limit-and-continue.ts`.
- `durable/src/harness/live.ts` (`LiveState`, `ToolSlot`, `RunFailure`),
  `inbox.ts` (`InboxItem`), `usage.ts`, `entries.ts` (entry kinds),
  `tools/edit.ts` (`EditToolDetails`), `tools/read.ts`, `tools/bash.ts`.
- coding-agent `src/core/system-prompt.ts` (`buildSystemPromptSections`:
  preamble, tools, rules, cwd).
- pi-ai `types.ts`: `Message`, `AssistantMessage` content parts (`text`,
  `thinking`, `toolCall`), `Usage`, `StopReason`.

## Decisions for this phase

- **Every conversation is ownerless** (`createConversation({ ownership: {
kind: "ownerless" } })`). The durable root conversation isn't used.
- **The first message creates the conversation.** There's no "empty
  conversation" state on the server. `POST /api/conversations` creates and
  submits in one call, so a failed submit can't leave an empty conversation
  (if `submit` throws after creation, delete it as in 3.3).
- **Ids:** the API uses durable's `ConversationId` and `EntryId` strings
  as-is. Routes: `/` (new), `/?project=<id|none>`, `/c/:conversationId`.
- **Enter while busy steers; Alt+Enter queues a follow-up** (pi's keys).
  When idle, both start a run. Esc in the composer stops the run.
- **Title:** the first line of the first message, trimmed to 80
  characters. After the first run, an `afterRun` hook asks the cheapest
  priced text model of the conversation's provider (same credentials; the
  conversation's model when the catalog has no prices) for a 3–6 word title
  (one request, no tools, no reasoning),
  but only while the title is still the automatic one. A user rename stops
  automatic titles (`titleSource: "user"`).
- **Thinking blocks** are shown collapsed by default, with a toggle (pi's
  Ctrl+T equivalent: ⌘⇧H, saved as a setting).
- **Tool output** is collapsed after the call ends, except errors. Expand
  all with ⌘O (pi's Ctrl+O).
- **Status** comes from the index (Phase 0): `working`, `waiting`, `settled`.
  Settling is blocked while working.
- **Deleting** sets `deletedAt`, aborts the run, removes the scratch folder,
  and drops it from the index. It's not undoable. Confirm in the UI.
- **System prompt:** port pi's sections but not its docs section (it points
  at pi's own docs). Preamble: "You are a coding assistant running inside
  Alex, a coding agent harness. Help users inspect files, run commands, and
  modify code."

## Data changes

Extend `AlexConversation` (Phase 0): bump `version` to 2 and add
`migrate(value, fromVersion)` (supported by `defineDoc`) that sets
`titleSource: "auto"`:

```ts
titleSource: "auto" | "user";
```

## API (types in `packages/protocol/src/conversations.ts`)

```ts
export type UserContent =
  | string
  | (
      | { type: "text"; text: string }
      | { type: "image"; data: string; mimeType: string }
    )[];
export type CreateConversationBody = {
  requestId: string; // client UUID; retries return the same conversation
  projectId: string | null;
  model: { provider: string; modelId: string };
  thinking: string;
  content: UserContent;
};
export type SubmitBody = {
  requestId: string;
  content: UserContent;
  mode: "steer" | "followUp";
};
export type ConfigureBody = {
  model?: { provider: string; modelId: string };
  thinking?: string;
};
export type ConversationMeta = ConversationSummary & {
  cwd: string;
  projectMissing: boolean; // projectId set but the project was removed
  model?: { provider: string; modelId: string };
  thinking: string;
};
```

| Method | Path                                                     | Body / response                                                  |
| ------ | -------------------------------------------------------- | ---------------------------------------------------------------- |
| POST   | `/api/conversations`                                     | `CreateConversationBody` → `{ conversationId }`                  |
| GET    | `/api/conversations/:id`                                 | `ConversationMeta`                                               |
| POST   | `/api/conversations/:id/messages`                        | `SubmitBody` → `{ submissionId }`                                |
| DELETE | `/api/conversations/:id/inbox/:submissionId`             | 204. Withdraw a queued message                                   |
| POST   | `/api/conversations/:id/abort`                           | 204, after the conversation is idle                              |
| POST   | `/api/conversations/:id/continue`                        | `{ requestId }` → `{ submissionId }`. 409 `conversation_busy`    |
| PATCH  | `/api/conversations/:id`                                 | `{ title?, settled? } & ConfigureBody` → `ConversationMeta`      |
| DELETE | `/api/conversations/:id`                                 | 204                                                              |
| GET    | `/api/conversations/:id/entries?min=&max=&order=&limit=` | `{ items: EntryRecord[], next?: string }`, for transcript paging |

Socket topics: `conversations` (Phase 0) and `conversation` (Phase 0;
the value is durable's `ConversationView` with the Alex document mounted at
`docs["alex.conversation"]`, so the conversation page needs no metadata
request; `GET /api/conversations/:id` stays for HTTP clients).

Error codes: `conversation_not_found`, `conversation_busy`,
`conversation_deleted`, `model_unavailable`, `project_missing`.

`requestId` makes retries safe: durable's `submit({ requestId })` returns
the existing submission. For creation, keep a `Map<requestId,
conversationId>` for 10 minutes (and store `requestId` in the Alex doc) so a
retried create returns the same conversation.

## Tasks

### 3.1 Registry and system prompt

`agent/registry.ts`:

- `registry.install(createCodingTools({ images: await
createNodePhotonImages() }))` from `@earendil-works/pi-durable/tools` and
  `/images/node`.
- `alex.core` extension (`defineExtension`) with sections, in this order:
  - `preamble` (`tag: false`): the preamble above.
  - `tools`: one line per offered tool (`- read: Read file contents`, …), like
    pi's `toolSnippets`, then "Additional tools may be available." Build it
    from `input.agent.tools` so it follows what's enabled.
  - `rules`: pi's rules for the enabled tools (port `buildRules` from
    coding-agent's `system-prompt.ts`), plus "Be concise in your responses"
    and "Show file paths clearly when working with files".
  - `cwd`: `input.env?.cwd`.
- Sections must return the same text for the same inputs (no timestamps), so
  provider prompt caches stay warm.
- `settings`: getters for `retry`, `toolExecution`, `steeringMode`,
  `followUpMode` over Alex settings with pi's defaults. Phase 5 adds UI for
  them.

Test: render the prompt for a faux conversation and snapshot it.

### 3.2 Conversation service

Extend `agent/index.ts` (still the only durable importer):

- `createConversation(body)`:
  1. Resolve the cwd: the project's path (`project_missing` if gone), or
     `createScratch()`.
  2. Check the model has auth (`models.checkAuth(provider)`), else
     `model_unavailable`.
  3. `harness.createConversation({ ownership, agent: { model, thinkingLevel,
cwd }, init: tx => write AlexConversationDoc })`.
  4. `conversation.submit({ type: "input", content, requestId })`.
  5. `projects.touch(projectId)`.
     If 3 fails, remove the scratch folder. If 4 fails, run `delete`.
- `submit(id, body)`: `submit({ type: "input", content, requestId,
whenBusy: body.mode })`. Reject deleted conversations.
- `withdraw(id, submissionId)`: `harness.submission(id)` then `abort()`.
- `abort(id)`: `conversation.abort(context)`.
- `continueRun(id, requestId)`: `submit({ type: "continue", requestId })`;
  map `ConversationBusy` to 409.
- `configure(id, change)`: `conversation.configure({ model, thinkingLevel })`.
  Validate the model with `models.getModel`.
- `update(id, { title, settled })`: commit to `AlexConversationDoc`
  (`titleSource: "user"` when title is set). Settling while working → 409.
- `delete(id)`: commit `deletedAt`, `abort()`, `removeScratch` if
  `scratch`.
- `meta(id)`: from the Alex doc, `conversation.agent()`, and the projects
  store.
- `entries(id, query)`: `conversation.entries(...)` for paging.

Map durable errors (`ConversationBusy`, `ConversationIdle`,
`SessionFailed`) to API errors in one place.

Tests (faux provider, temp home): create → answer arrives; retry with the
same `requestId` → same conversation and one user entry; steer during a
faux tool call lands before the next model turn; follow-up lands after the
answer; withdraw removes a queued item; abort ends the run with
`runFailure.reason = "aborted"`; continue after a faux model error; delete
removes the scratch folder and hides the conversation; restart mid-run and
the run resumes (`harness.resume()`).

### 3.3 Automatic titles

An `afterRun` hook in `alex.core` (or a separate `alex.titles` extension):
when `titleSource === "auto"` and this is the first completed run, create a
`runEndTask` that calls `models.completeSimple` with the provider's cheapest
model (see Decisions), a 1-message prompt ("Give a 3–6 word title for this request. Reply
with the title only."), `maxTokens: 30`, and writes the cleaned result to
the Alex doc. Failures are ignored (keep the first-line title). Check
durable's `runEndTask` and `defineTask` API before writing it; if a task is
too heavy, do it from the backend after `submission.wait()` instead and note
that here.

### 3.4 Web: data layer

Replace `features/workspace/` with `features/conversations/`:

- `useConversationList()`: the `conversations` topic → `ConversationSummary[]`,
  with the sidebar's project filter and search.
- `useReplica(id)` / `useReplicaState(replica, select)`: the `conversation`
  topic → a view replica (Phase 0 view store), merged into a
  `ConversationTranscript` (durable's, per Phase 0 task 0.9). Components
  subscribe to the slice they read, so only the transcript and composer
  re-render while an answer streams. The transcript loader calls
  `GET /entries`. On reconnect, resubscribe with `from = transcript.resume`.
- `useActiveConversation()`: the routed conversation, from the view's
  `alex.conversation` and `pi.agent` documents, plus its commands.
- `useModelChoice()`: model and thinking, local for a new conversation and
  `PATCH` for an existing one.
- Mutations: plain functions over `lib/api.ts` with a fresh
  `crypto.randomUUID()` request id per user action, reused on retry.
- Derived selectors (pure functions, unit-tested with Vitest):
  - `isBusy(view)`: `docs["pi.live"].run !== undefined`.
  - `streaming(view)`: `docs["pi.live"].generation?.message`.
  - `runningTools(view)`: `docs["pi.live"].tools`.
  - `queue(view)`: `docs["pi.inbox"].items` (steer and followUp only).
  - `failure(view)`: `docs["pi.live"].runFailure`.
  - `retry(view)`: `docs["pi.live"].generation?.retry`.
  - `usageTotals(view)`: sum of `docs["pi.usage"].models` (tokens, cost).
  - `contextUsage(entries, model)`: the last assistant message's
    `usage.input + cacheRead + cacheWrite` over `model.contextWindow`.
  - `toItems(transcript)`: entries → render items (below), pairing each
    `toolCall` in an assistant entry with its `pi.tool-result` entry by
    `toolCallId`, and with the live `ToolSlot` while it runs.

Render item kinds: `user`, `assistantText`, `thinking`, `toolCall` (with
args, live slot or result), `system` (hidden; a "Instructions changed"
marker only if useful), `reset`, `compaction` (Phase 5 renders it; show a
plain marker now), `error` (assistant entry with `stopReason: "error"` or
`"aborted"`), and `gap`/`loadEarlier` from the transcript.

### 3.5 Web: conversation view

Rebuild `components/thread-view.tsx` as `components/conversation-view.tsx`
on the render items, reusing the existing `ui/message`, `bubble`, `trace`,
`marker`, and `message-scroller` components:

- **User message:** text (preserve newlines), image thumbnails (Phase 4
  adds sending them; render them now if present).
- **Assistant text:** Markdown (add `react-markdown` + `remark-gfm`, code
  blocks with copy). Streaming text renders from the live partial and is
  replaced by the committed entry. No layout jump at the swap: same
  component, keyed by position.
- **Thinking:** collapsed "Thinking" trace line, expandable; redacted
  thinking shows "Thinking hidden by the provider".
- **Tool calls:** a `Trace` per call with a one-line title and a body:
  - `bash`: `$ command`, the live `output` tail while running, the final
    output after, exit code badge when nonzero, "truncated" note with the
    full output path when `structuredOutput.fullOutputPath` exists.
  - `read`: path, `offset`–`limit` range, line count; image results as a
    thumbnail.
  - `edit`: path and a unified diff from `details.diff` (green/red lines,
    monospace, first changed line number).
  - `write`: path and the first 20 lines of `content`, with "Show all".
  - Other tools: name, JSON args, text output.
  - Errors (`isError`): red title, output expanded, diagnostics listed.
- **Run state:** while `run` is set and nothing is streaming yet, a
  "Working…" line with a spinner. Retries: "Retrying in Ns: <error>".
- **Failure banner** from `runFailure`: reason in plain words (`model_error`
  → "The model returned an error", `no_model` → "No model is set",
  `turn_limit` → "Stopped after N turns", `interrupted` → "Interrupted",
  `aborted` → "Stopped"), the detail, and a Continue button (except for
  `aborted` and `nothing_to_answer`).
- **Queued messages:** above the composer, each with its mode (Steer /
  Follow-up) and a withdraw button.
- **Scrolling:** stick to bottom while streaming unless the user scrolled
  up; show "Jump to latest". `loadEarlier` when the top marker is visible;
  `fillGap` for gaps.

### 3.6 Web: composer

Rebuild `components/composer.tsx` on real data:

- Enter sends; Shift+Enter inserts a newline; Alt+Enter queues a follow-up;
  when busy, Enter steers. Esc stops the run (when busy and the composer is
  focused). The send button shows "Steer" while busy, with a menu for
  "Queue follow-up".
- Model and thinking selects (Phase 1 hooks). Before the conversation exists
  they're local state seeded from settings; after, they call `PATCH`
  (`configure`), applying from the next request.
- Project picker before the first message (Phase 2). Branch read-only.
- Attachments: remove the prototype's name-only attachments for now; Phase 4
  adds real ones. (Keep the drop zone markup if it helps Phase 4.)
- Disabled with a reason when no model is available or the project is
  missing.
- Drafts: keep the unsent text per conversation in `sessionStorage`.

### 3.7 Web: sidebar, header, palette, shortcuts

- Sidebar list from `useConversations()`, grouped and filtered by project as
  today; status dots from `status`; "Project removed" label when
  `projectMissing`.
- Header: title (click to rename inline), status badge, settle/reopen,
  a menu with Delete (confirm dialog).
- Footer under the composer: model, thinking, context % bar, total tokens,
  cost (`$0.042`), from the selectors.
- Command palette and shortcuts use real conversations. Waiting
  conversations 1–9, previous/next, stop, settle, cycle model and thinking.
- Routes: `/c/:id`. Unknown or deleted id → not found
  page.

### 3.8 Delete the mocks and finish the rename

Delete `features/workspace/mock-store.ts`, `data.ts`, `use-workspace.ts`
(replaced by `features/conversations/*` and smaller hooks), and anything
only they used. Rename files, components, props, and UI text from
thread to conversation (`thread-page.tsx` → `conversation-page.tsx`,
`new-thread-page.tsx` → `new-conversation-page.tsx`, "Settle thread" →
"Settle conversation", etc.). Update `apps/web/README.md`: remove the mock
data section and `?latency=`.

Check: `grep -ri "thread\|mock" apps/web/src` returns nothing except
unrelated words (review each hit).

## Definition of done

- With a connected provider, a user can create a conversation in a project
  and in scratch, watch the agent read, edit, and run commands with live
  output, steer and queue follow-ups, withdraw a queued message, stop, see a
  failure and continue, switch model and thinking mid-conversation, rename,
  settle, reopen, and delete.
- Closing the browser mid-run and reopening shows the run still going (late
  join); killing the backend mid-run and restarting resumes it.
- Reloading a long conversation loads the newest page and "Load earlier"
  works.
- Backend tests from 3.2 and web selector tests pass.
- No mock code, no "thread" in code or UI.
- READMEs updated with the real behavior and shortcuts.

## Notes

- Durable 1.5.0 IDs are numeric brands, not strings. As in Phase 0,
  command replies and routes stringify IDs; durable views and entry pages keep
  their native numeric IDs. The adapter validates and decodes route IDs.
- Automatic titles use a durable `alex.title` run-end task, with a persisted
  attempt flag, a 15-second timeout, and rename/deletion checks before writing.
  Title failures keep the first-line fallback.
- Configuration and settle checks update the typed `pi.agent` and Alex
  documents in one conversation commit, so settling cannot race admission.
- Creation deduplication shares one in-flight promise per request ID between
  concurrent retries; once it settles, the persisted `requestId` in the
  conversation index answers later retries, including after a restart. No
  time-based cache is needed. A creation whose first admission fails is
  deleted and forgets its `requestId`, so the client's retry starts fresh.
- Durable entry pages return an object cursor, not a string. The HTTP bounds
  are durable's inclusive `minEntryId`/`maxEntryId` with an `order`, so the
  transcript loader passes its query through unchanged. `next` is the
  inclusive bound for the following page in the same order. The loader keeps
  cursor presence (needed to keep "Load earlier" available) without exposing
  durable storage cursors.
- Durable errors (`ConversationBusy`, `SessionFailed`) are translated once in
  `agent/errors.ts` and mapped to the wire in `http/errors.ts`. Alex never
  submits with `whenIdle: "reject"`, so `ConversationIdle` has no mapping.
- The conversation service lives in `agent/conversations.ts`; `agent/index.ts`
  is the public surface. Test fixtures (`agent/testing.ts`,
  `agent/testing/`) are excluded from the production build.
- Durable shell `structuredOutput` is normally program-only. An `afterTool`
  hook preserves it in result `details` for exit-code and truncation rendering,
  including on late join.
- The `conversation` topic mounts the Alex document with `harness.watchDoc`
  beside durable's view watch (`agent/index.ts`): its changes arrive as an
  `["s", ["docs", "alex.conversation"], doc]` patch, and a folded view frame's
  root replacement is resent with the document merged in.
- `showThinking` is an Alex user setting, default false. Tool expansion is a
  view-local toggle. The wire thinking value uses the shared `ThinkingLevel`
  union rather than an unconstrained string.
- Verification: backend lifecycle tests cover queue ordering, withdrawal,
  abort/continue, deletion, v1 document migration, paging, creation deduplication,
  and an actual SIGKILL/restart during streaming. Web tests cover selectors and
  multi-page earlier/gap loading. Chromium against the built app with a faux
  provider exercised read/write/edit/bash, queue/withdraw, stop, failures,
  rename, settle/reopen, deletion, persisted drafts/thinking,
  late join, offline/reconnect, and long-history paging. Layouts at 320px,
  390px, and desktop had no horizontal overflow.
- Real provider accounts and physical-phone/PWA behavior were not verified;
  they remain manual checks. No real model API was called by tests.
- The remaining case-insensitive `thread|mock` matches in web source are
  Vitest's `mockResolvedValue`/`mockRejectedValue` test-double methods only.
- Storage/socket fixtures can create empty conversations only through
  `agent/testing.ts`; production creation always submits the first message.
