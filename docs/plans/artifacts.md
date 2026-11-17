# Plan: artifacts

Status: proposed, not approved.

The agent writes HTML pages and Markdown documents for the owner. The owner sees
and uses them in the chat, in a side panel beside it, or full screen. They are
called artifacts. Each one belongs to a conversation, keeps every version, and is
stored as a snapshot in the conversation's worker. Nothing is written to the
project folder.

Read `docs/architecture.md`, `docs/storage.md`, and `AGENTS.md` first. The
reference implementation is p2's `../pi/apps/p2/plugins/artifacts/` and
`../pi/apps/p2/docs/artifacts.md`. Copied files carry the
`Adapted from pi/apps/p2/<path> (MIT)` header.

## Decisions

- **Snapshots, not workspace files.** An artifact version is stored once and
  never changes. If the agent later edits a file or runs `git checkout`, a page
  shown earlier in the chat stays the same. A `path` argument copies a file's
  current text into a new version; the file is not linked.
- **Two kinds: `html` and `md`.** SVG and other files are out of scope. A
  version holds at most 2 MiB of UTF-8 text.
- **Artifacts go with the conversation.** They live in the worker's store
  (`workers/conversation/<id>/store.sqlite`). Deleting the conversation deletes
  its folder, so the artifacts go too, with no cleanup code. Fork, when it lands,
  copies them (see [Fork](#fork)).
- **One tool, `artifact`.** The agent writes, edits, reads, lists, and deletes
  through one tool with an `action` field, as Pi Pocket does. It costs fewer
  prompt tokens than p2's twelve tools, and codemode scripts call it as
  `tools.artifact(...)`.
- **The page runs in a sandbox.** HTML is served from `/artifact-frame` under
  `Content-Security-Policy: sandbox allow-scripts`. The page gets an opaque
  origin, so it can't read the owner's cookie, call `/chord`, or touch the app's
  DOM. Owner access means running tools on the host, so this boundary is
  required, not optional.
- **One viewer, three places.** The same frame component renders in the tool
  card, in the side panel, and in a full-screen or separate-tab view.

### Why the worker store and not the server store

p2 stores artifacts on the server so that an archived session's pages still
serve without starting a worker. Alex has no archive, and opening a
conversation already holds `Chat`, which starts its worker. Keeping artifacts
in the worker means:

- the conversation's data stays in one place;
- delete needs no new code;
- fork copies them along with the rest of the worker data.

The cost: opening an artifact URL in a new tab starts an idle worker. That
takes the usual worker start time, and the worker stops again after five idle
minutes.

## Names and files

| Path                                          | What it holds                                                           |
| --------------------------------------------- | ----------------------------------------------------------------------- |
| `apps/backend/plugins/artifacts/package.json` | `{ "name": "@alex/artifacts", "private": true, "type": "module" }`      |
| `apps/backend/plugins/artifacts/contract.ts`  | Schemas, `ArtifactData` (local), `ConversationArtifacts` (remote)       |
| `apps/backend/plugins/artifacts/tables.ts`    | Worker tables                                                           |
| `apps/backend/plugins/artifacts/worker.ts`    | The worker facet: the store object and the `artifact` tool              |
| `apps/backend/plugins/artifacts/tool.ts`      | The tool's schema, prompt text, and actions                             |
| `apps/backend/plugins/artifacts/server.ts`    | The server facet: the `/artifact-frame` route and its CSP               |
| `apps/backend/plugins/artifacts/frame.ts`     | `FRAME_CSP` and `framePage(html)`, the scripts put in front of the page |
| `apps/backend/test/artifacts/`                | Backend tests                                                           |
| `apps/web/src/features/artifacts/`            | Hooks, the frame, the tool card, the panel, and the list                |

Host wiring: `src/app/v1/index.ts` adds `"artifact_not_found"` and
`"artifact_too_large"` to `ErrorCode`. `apps/web/vite.config.ts` proxies
`/artifact-frame` to the backend in development.

## Stored data

Worker tables in `tables.ts`, owned by `local("alex.artifact-data")`:

| Table               | Key             | Columns                                                                                       |
| ------------------- | --------------- | --------------------------------------------------------------------------------------------- |
| `artifacts`         | `id`            | `id`, `kind` (`html`/`md`), `title`, `latest: int`, `createdAt`, `updatedAt`, `deleted: bool` |
| `artifact_versions` | `id`, `version` | `id`, `version: int`, `content`, `bytes: int`, `callId`, `at: int`                            |

- `id` is a slug, `^[a-z0-9][a-z0-9-]{0,63}$`. A write without an ID makes one
  from the title and adds `-2`, `-3`, and so on when the slug is taken.
- `callId` is the tool call that wrote the version. A call that Durable replays
  after a crash finds its own row and returns it, so a replay never writes a
  second version. The tool is declared `replay: "safe"` on that basis.
- Delete sets `deleted` and keeps the versions. Cards that showed the artifact
  say **Artifact deleted**. Writing a new version to a deleted ID brings it back.
  Keeping the rows also keeps fork simple.
- Both tables start at v1. Add them to the inventory in `docs/storage.md` in the
  commit that creates them.

## The tool (`tool.ts`)

```ts
type ArtifactArgs =
  | {
      action: "write";
      id?: string;
      title?: string;
      kind?: "html" | "md";
      content?: string;
      path?: string;
    } // exactly one of content or path
  | { action: "edit"; id: string; edits: { old: string; new: string }[] }
  | { action: "read"; id: string; version?: number }
  | { action: "list" }
  | { action: "delete"; id: string };
```

- `write` without `id` creates an artifact; with `id`, it adds the next version.
  `kind` is inferred from a `path`'s extension (`.html`, `.htm`, `.md`,
  `.markdown`). Otherwise it is required for a new artifact. An existing ID keeps
  its kind; a different `kind` fails.
- `path` resolves against the conversation's `cwd` and goes through the same
  checks as `plugins/files/paths.ts`. It is read through the conversation's
  execution environment, so a remote project later needs no change.
- `edit` applies exact replacements to the latest version. Each `old` must
  occur exactly once, or the call fails and lists the edits that did not match.
- Every action returns `{ id, kind, title, version }`, and `read` adds
  `content`, as text and as `details.artifact`. The card reads `details`, not
  the model's text.
- The prompt section, about 10 lines, says when to use an artifact: a page the
  owner will look at or use, or a document longer than a reply. It also says
  pages must be self-contained (inline CSS and JS, or https CDN links) and that
  local network requests are blocked.

## The frame route (`server.ts`, `frame.ts`)

`GET /artifact-frame?conversation=<id>&id=<artifact>&version=<n>`, contributed
to `Http` by the server facet. The route is not `public`, so it needs the owner's
session. It is not `page` either: Chord refuses a navigation from another site.

1. Check that `conversation` is a UUID, `id` matches the slug pattern, and
   `version` is a positive integer. Otherwise answer 404.
2. Read the version through `ConversationArtifacts` (`read`) in the request's
   context. This starts the worker if it is idle.
3. A `md` artifact answers 404; Markdown renders in the app (see below).
4. Answer `framePage(content)` with these headers:
   - `Content-Security-Policy: FRAME_CSP; frame-ancestors 'self'`. Adapt
     `FRAME_CSP` from p2's `frame.ts`, but drop `'unsafe-eval'` until a later
     slice needs it.
   - `Cache-Control: no-store`, `Cross-Origin-Resource-Policy: same-origin`,
     `X-Content-Type-Options: nosniff`.

The server facet also contributes `csp: { "frame-src": ["'self'"] }`, because
Chord's default is `default-src 'none'`. The service worker has
`navigateFallback: null` and caches only scripts, so it never serves the frame.

`framePage` puts one script before the page's own: the diagnostics script from
p2 (content height, errors, console warnings, CSP violations), posted to the
parent as `{ channel: "alex-artifact", … }`. The web frame accepts a message
only when `event.source` is its own iframe's `contentWindow`.

## Web

### Data

`use-artifacts.ts` holds `ConversationArtifacts` (owner variant): `list` state
(the `artifacts` rows without content), and `read({ id, version })` for Markdown
and for the panel's version picker.

### The frame (`artifact-frame.tsx`)

- `<iframe sandbox="allow-scripts" src="/artifact-frame?…">`. The `sandbox`
  attribute and the CSP header both apply, so either one alone still isolates
  the page.
- Height: in a card, the frame follows the reported content height, from 120
  px up to 70 vh, and then scrolls inside. In the panel and full screen, it fills
  the space.
- Markdown renders with the app's `Markdown` component, not in a frame.

### In the chat

- `conversation-tool.tsx` renders `ArtifactTool` for `artifact` calls whose
  action is `write` or `edit`. The title reads `artifact · <title> v<n>`, and
  the body is the frame for that exact version, so older cards keep showing
  what they showed.
- Codemode cards show the same card below the script for each nested `artifact`
  write or edit. `NestedCall` gains `details` for that.
- A card mounts its frame only within one viewport of the visible area, using
  an `IntersectionObserver`. It keeps its last height while it is unmounted, so
  scrolling never jumps. This follows p2's `inline-size.ts`.
- Card actions: **Open beside the chat**, **Full screen**, and **Open in new
  tab** (the frame URL itself).

### Beside the chat

- The panel has no URL route. The open artifact and version live in the
  history entry's state, as the files panel's views do
  (`features/files/panel.ts`), so the address stays `/c/<id>`. The version
  defaults to the latest.
- The panel reuses the files panel's layout: a full page on phones, and a
  resizable panel from `md` up, under its own `localStorage` width key,
  `alex.artifacts.width`. Generalizing the files panel's shell into one shared
  side panel is part of this slice: two copies of the resize code would differ
  over time.
- The top bar has the title, a version select, **Full screen**, **New tab**,
  and close.
- **Full screen** hides the chat and the sidebar. It is part of the same
  history entry state. Escape or the close button returns to the panel.
- The artifact list is a panel view in the same history entry state, newest
  first. The
  conversation header gets an **Artifacts** button with a count, shown when the
  count is greater than 0.

## Fork

Fork is on the roadmap but doesn't exist yet. When it lands, it copies the
artifact rows whose `callId` belongs to an entry at or before the fork point.
Artifacts written after that point stay with the original. This is why each
version records `callId`. Write the rule into the fork plan.

## Tests

Backend, in `apps/backend/test/artifacts/`, with the faux provider:

| Test                                    | Expectation                                                                                                       |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Write, write again, edit                | versions 1, 2, 3; `read` without `version` returns 3                                                              |
| Write from `path`, then change the file | the version keeps the old text                                                                                    |
| A replayed call                         | one version, not two                                                                                              |
| Edit whose `old` matches twice or never | fails; no version written                                                                                         |
| Over 2 MiB                              | `artifact_too_large`                                                                                              |
| Codemode calls `tools.artifact`         | the version is written; the result reaches the script                                                             |
| Frame route                             | owner gets the page with the sandbox CSP; no session gets 401; a cross-site request is refused; a bad ID gets 404 |
| Delete the conversation                 | its worker folder, artifacts included, is gone                                                                    |

Web, with Vitest beside each module: panel views in history, the card for direct and
nested calls, and frame messages from another `source` being ignored.

Manual check in Chrome at 390×844 and at desktop size, light and dark: ask for
an interactive chart. Use it in the card, open it beside the chat, go full
screen, open it in a new tab, then ask for a change and check that the old card
still shows version 1. Record the result in the commit message.

## Commits

1. `feat(artifacts): stored artifacts and the artifact tool`: tables, tool,
   contract, backend tests, and the `docs/storage.md` inventory.
2. `feat(artifacts): sandboxed frame route`: `server.ts`, `frame.ts`, CSP, and
   the route tests.
3. `feat(web): artifact cards in the chat`, including nested codemode calls.
4. `feat(web): artifacts beside the chat`: the shared side-panel shell, the
   panel, full screen, the list, and the header button.

Each commit updates `docs/architecture.md` with an "Artifacts" section and
passes `npm run format:check`, `npm run typecheck`, `npm test`, and
`npm run build`.

## Later

In the order they are likely worth doing:

1. **Errors back to the agent.** Page errors that no message has carried yet
   are sent with the owner's next message as an `<artifact-errors>` block, once.
   This lets the agent fix a broken page without being told. It follows p2's
   `MessageContexts`.
2. **Saved page state.** A small `postMessage` bridge (`window.alex.state`,
   `setState`), with up to 256 KiB of JSON per artifact, saved in the worker.
3. **Selections.** The page sends a selection, which goes with the next
   message.
4. **Agent checks.** Headless screenshots or `eval` in an open page, as T3
   Code and p2 do.

## Open questions

- Should `edit` and `write` cards collapse to one line once a newer version
  exists further down the conversation, to save space?
- Is the 2 MiB cap right for single-file pages with inlined images?
