# Phase 4: UX patterns from p2

Depends on: phase 3. Independent of phases 5 and 6.

## Goal

Alex feels instant and survives flaky phone networks:

- Messages never wait for the connection.
- Creating a conversation opens it at once.
- Toggles and renames show their result immediately.
- Drafts follow you between devices.
- Unread answers are marked.

## References

All paths are under `../pi` (see [The pi repository](README.md#the-pi-repository)).

- p2 (`../pi/apps/p2/`): `docs/optimistic-ui.md` (the rules, read it first), `plugins/chat/outbox.ts`
  (`Outbox`, `retryDelay`, `GIVE_UP`), `plugins/chat/session-start.ts` (first message
  with a client-chosen ID), `src/runtime/web.tsx` (`useOptimisticCall`),
  `plugins/drafts/*` (restored drafts), `plugins/search/contract.ts` (`SessionReads`
  for unread), and `src/web/composer-state.tsx`.
- Chord (`../pi/packages/chord/`): decision "A call's answer follows its state"
  (`docs/decisions.md`),
  `src/react/README.md` (`usePageState`), and example `63-optimistic-answers.ts`.

## Rules (from p2's optimistic UI)

1. A method that should feel instant awaits its own effects on the host that answers
   (phase 3 already does this for `rename`, `settle`, and `configure`).
2. A call's answer arrives after its state, so the page shows a guess while the call
   is in flight and drops it when the call settles: success replaces it with the real
   value in the same frame, and failure rolls it back by itself.
3. Work whose effect comes later (a job, a worker start) shows a pending state, never
   a guessed outcome.

## Steps

### 4.1 Outbox

- Adapt p2's `Outbox` into `apps/web/src/features/composer/outbox.ts` (with an
  attribution header): one outbox per conversation for the page's life.
  - `add(message)` queues it.
  - `connect(sender | undefined)` is called while the `Chat` reference is `live`.
  - It sends in order, one at a time.
  - It retries with `retryDelay` (0.5 s doubling to 10 s) and gives up after 6
    failures while connected.
  - A refused message goes back to the composer (`restore`).
  - An accepted one stays shown until the transcript shows it, or 10 s.
- `Outgoing`: `{ id: requestId (uuidv7), text, whenBusy, item, sent? }`. `item` is the
  user message as the transcript will render it.
- **Refused** (don't retry): `invalid`, `forbidden`, and `PluginError` codes
  `model_unavailable` and `conversation_deleted`. Anything else (`unavailable`, link
  loss) retries.
- The composer adds to the outbox and clears at once. The transcript renders
  outgoing items after the window (`selectors.ts`), marked "Sending…" until sent and
  "Queued" for a follow-up.
- Stop (`Chat.stop`) takes the unsent messages back into the composer
  (`takeUnsent`).
- `Chat.send` already deduplicates by `requestId` (phase 3). Check it holds across a
  worker restart. It's persisted in Durable's submission, so it should.

### 4.2 Client-chosen IDs

- `Conversations.create` takes `id` (a UUIDv7 made by the page). If the ID already
  exists with the same `requestId`, it answers the existing row, so a retry is
  idempotent. A different `requestId` is `invalid`.
- The new-conversation page:
  1. Makes the ID.
  2. Navigates to `/c/<id>` at once.
  3. Holds `Chat { conversation: id }` (the worker starts beside the create).
  4. Puts the first message in that conversation's outbox, whose sender for a
     not-yet-created conversation is `Conversations.create`.

  A refused create puts the text back into the new-conversation composer and
  navigates back. Follow p2's `session-start.ts`.
- `Chat`'s state for an ID with no catalog row yet: the hold waits in `loading`
  (the start waits up to 10 s for the row, as p2 waits for a copy's row). The page
  shows the outgoing message meanwhile.

### 4.3 Optimistic updates

- Add `useOptimisticCall(value, apply, onError)` to `apps/web/src/lib/` (p2's, 20
  lines: React's `useOptimistic` plus `useTransition`).
- Use it for:
  - the title rename (header and sidebar row);
  - settle and reopen;
  - model and thinking (picker and footer);
  - project rename and remove;
  - settings toggles;
  - device rename.
- Errors go to the existing toast or inline error.
- Put the guess where the value renders. For a value shown in two places (title in
  header and sidebar), put the action where the sidebar renders the rows. The
  header takes the real value with the answer.

### 4.4 Drafts on the server

- Worker document `alex.draft` (singleton, persisted, version 1): `{ text, updatedAt
  }`. Methods on `Chat`: `saveDraft({ text })`, debounced 500 ms on the page, and
  `draft` as state.
- The composer starts from `chat.draft` when its local text is empty. Typing sets
  local state and saves. Sending clears it on the server.
- Before a conversation exists (the new-conversation page), keep the text in
  `usePageState("alex.new-draft", "")`.
- Remove the `sessionStorage` draft code in `components/composer.tsx`.
- Restored queued inputs (Stop takes queued follow-ups back): `Chat.stop` returns
  their texts. The page puts them into the composer (no p2 `DraftStore`: Alex has one
  author).

### 4.5 Unread marks

- The catalog's `lastAnswer` (the entry ID of the newest assistant answer) is
  reported by the worker after each run. `readThrough` is written by
  `Conversations.markRead({ id, through })`, called when the conversation page shows
  the newest entry while the tab is visible.
- The sidebar row is bold with a dot when `lastAnswer > readThrough` and the
  conversation isn't open.

### 4.6 Page state across remounts

`usePageState` (`@earendil-works/chord/react`) for:

- the transcript's scroll anchor per conversation;
- the sidebar's filter and search text;
- the settings tab.

A phase 6 reload never remounts our components (the UI isn't a plugin), but a
reconnect or route change keeps them anyway.

## Tests

- **Vitest**, ported from p2's outbox cases:
  - In order, one at a time.
  - Retry with backoff.
  - Gives up after 6.
  - A refusal goes back to the composer.
  - Stop takes unsent messages.
  - An accepted message stays until shown.
- **`useOptimisticCall`:** the guess is shown, then replaced by the answer; failure
  rolls back.
- **Backend:**
  - `create` with the same `id` and `requestId` twice makes one row and one
    submission.
  - Same `id`, another `requestId` is refused.
  - `saveDraft` persists across a worker restart.
  - `markRead` and unread.
- Browser end-to-end covers connection loss in phase 7.

## Acceptance

- With the backend stopped, type and send two messages: they show "Sending…". Start
  the backend: they're sent once each, in order.
- New conversation: the URL changes and the message shows before the server answers.
- Rename shows the new title at once. With the worker failed, the rename reverts and
  an error shows.
- A draft typed on the PC shows on the phone.
- All four checks pass.

## Commits

1. `feat(web): outbox for messages`.
2. `feat: client-chosen conversation IDs`.
3. `feat(web): optimistic rename, settle, model and settings`.
4. `feat(chat): drafts on the server`.
5. `feat: unread marks`.
