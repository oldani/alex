# Plan: fewer, faster tests

Status: in progress.

The recovery probe reproduced the 34.4s baseline. The second kill left
`auth.json.lock` in the test home throughout the wait. Credential reads
now bypass the lock; writes retain cross-process OAuth serialization.

## Goal

Make `npm test` fast enough to run before every `apply_changes` without
thinking about it, and make the suite cheaper to keep up. Keep the coverage
that protects Alex from breaking itself.

**No numeric targets.** A time or count target invites the wrong fixes:
deleting assertions, skipping tests, raising timeouts, or moving work out of
`npm test`. The plan names specific causes and specific cuts instead. The
"Expected" figures below are estimates for the record, not goals. Done means
every item below is done or dropped with a reason, not that a number was hit.

Wall time matters more than the count. Each backend test is already a merged
scenario, so deleting backend tests saves little. Most of the backend time is
spent waiting on real clocks.

## Decision: no browser end-to-end suite

Backend tests already run the real server, real worker processes, git, and
the faux provider over Chord links. A browser layer would replace almost none
of them, and it would add a slow, flaky step to the loop the agent runs before
every apply. Revisit only if web regressions start getting through that
component and logic tests miss.

## Baseline (measured 2026-11-20, 14 cores)

`node --test` runs each backend file in its own process, all files in
parallel. Tests inside a file run one after another. So the **slowest file
sets the wall time**, and the rest only add CPU load.

Slowest backend files, each run alone:

| File                                  | Tests | Time  | Where the time goes                                     |
| ------------------------------------- | ----- | ----- | ------------------------------------------------------- |
| `workers/recovery.test.ts`            | 1     | 34.5s | 30.3s waiting for the worker after the second `SIGKILL` |
| `worktrees/worktrees.test.ts`         | 8     | 17.4s | ~10s waiting for the 10s missing-folder poll            |
| `updates/updates.test.ts`             | 7     | 10.6s | real builds, a typecheck, and a 1 token/s answer        |
| `worktrees/conversations.test.ts`     | 2     | 10.0s | a 1 token/s answer that keeps a conversation busy       |
| `updates/resume.test.ts`              | 1     | 9.2s  | a 2 tokens/s answer across a restart                    |
| `updates/tool.test.ts`                | 3     | 7.4s  | a 4 tokens/s answer across a restart                    |
| `conversations/conversations.test.ts` | 5     | 5.8s  | default 40 tokens/s answers, 200ms sleep                |
| `voice/voice.test.ts`                 | 6     | 5.5s  | a fixed `setTimeout(1_000)` and the 300ms idle wait     |
| `workers/busy.test.ts`                | 1     | 4.1s  | 1 token/s answer plus a 1.3s sleep                      |
| everything else (40 files)            |       | ≤ 5s  | each under 3s, most under 1s                            |

Web: 38 files, 147 tests, 4s. Speed is fine there; the cost is upkeep.
Component tests change in most UI commits. For example,
`conversation-tool.test.tsx` changed 7 times in 30 days.

How to measure again (run from `apps/backend`):

```sh
for f in $(find test -name '*.test.ts' | sort); do
  s=$(python3 -c 'import time;print(time.time())')
  npx tsx --test "$f" >/dev/null 2>&1
  python3 -c "import time;print(round(time.time()-$s,1), '$f')"
done | sort -rn | head -15
```

### After the clock changes

Isolated file timings with the new runner (same machine, rounded):

| File                                  | Time |
| ------------------------------------- | ---: |
| `workers/recovery.test.ts`            | 3.6s |
| `worktrees/worktrees.test.ts`         | 4.4s |
| `updates/updates.test.ts`             | 2.5s |
| `worktrees/conversations.test.ts`     | 2.7s |
| `updates/resume.test.ts`              | 2.3s |
| `updates/tool.test.ts`                | 6.0s |
| `conversations/conversations.test.ts` | 3.0s |
| `voice/voice.test.ts`                 | 1.5s |
| `workers/busy.test.ts`                | 1.2s |

Both updates files reported intermittent failures during the timing run.
The tool file includes a duplicate apply scenario that Phase 2 removes.
The worktree file is close to chat (4.2s) and the other files. No extra
splits: the planned merges shorten those files without adding another test
process.

## Phase 1: speed, with no loss of coverage

Do this first. It gives most of the gain and deletes nothing.

### 1.1 Stale credentials lock after a crash (product bug, ~30s)

`FileCredentials.reload` takes the `auth.json` lock (`proper-lockfile`) on
every read. `LockedFile` treats a lock as stale only after
`staleMs = 30_000`. A worker that is `SIGKILL`ed while it holds the lock
leaves the lock behind, so the next worker waits up to 30s before its first
model call. The probe fits that: the test took 30.3s between the second kill
and the new worker running, while the first restart was fast. Not confirmed
yet.

This is a real user-facing delay after a crash, not only a test problem.

**Why the lock exists.** The server and every worker process open
`auth.json` themselves (`plugins/providers/server.ts` and `worker.ts`).

- **Writes need it.** An OAuth refresh token is often single-use: after one
  refresh, the old token stops working. `modify` holds the lock across the
  whole read, refresh, and write. Two workers whose token expires at the same
  moment then refresh once, and the second one reads the new token. Without
  the lock both would refresh, one would get `invalid_grant`, and the owner
  would be signed out. `providers/credentials.test.ts` guards this.
- **Reads don't need it for that.** Reads take the lock only because writes
  are in place: `writeFileSync` truncates the file and then writes it, so an
  unlocked reader could see an empty or half-written file. Every model call
  reads credentials, so every call in every worker takes the lock. That is
  why a kill so easily lands while a worker holds it.
- The "keep writes in place" comment comes from p2 with no reason given. Its
  usual reasons don't apply here. Alex owns `ALEX_HOME/auth.json`, so the file
  is never a symlink to keep. The providers service watches the folder by
  file name, which also sees a rename.

**Decided by the owner (2026-11-20):** reads don't lock, only writes do, and
the stale window gets shorter. Its own commit, first in the order.

1. **Confirm the cause first.** Rerun the probe and check for
   `auth.json.lock` in the temporary home while the test waits. If the lock
   isn't there, stop and find the real cause before changing credentials.
2. **Atomic writes** in `apps/backend/src/app/v1/node/locked-file.ts`. Under
   the lock, write `auth.json.<pid>.<random>.tmp` in the same folder with mode
   `0600`, then `renameSync` it over `auth.json`. A rename within one folder
   replaces the file in one step. Remove the "keep writes in place" note.
   A crash between the write and the rename leaves a temporary file that
   holds secrets. It is `0600`, but delete leftover `auth.json.*.tmp` files
   the next time a write takes the lock.
3. **Reads without the lock.** Add a `read()` to `LockedFile` that reads the
   file without locking: a missing file is `{}`, as today. `FileCredentials.reload`
   uses it. A reader sees the old file or the new one, never part of one.
   Keep the `lastGood` fallback for a file the owner broke by hand.
   `modify` and `delete` still read inside the lock, because they read,
   change, and write as one step.
4. **Shorter stale window, separate from the wait.** Today `staleMs` sets
   both when a lock counts as dead and how long a writer waits for it. These
   need different values:
   - `stale: 5_000`. `proper-lockfile` refreshes a live holder's lock every
     `stale / 2` (2.5s), so a slow OAuth refresh keeps its lock. A dead
     holder's lock expires within 5s.
   - The writer's wait stays at 30s, as its own constant. A second writer
     waits through a slow refresh instead of failing after 5s.
   - If the holder's event loop stalls past 5s, `proper-lockfile` reports
     the lock as compromised, and `throwIfCompromised` already refuses the
     write. That fails safe: the refresh is retried on the next call.
5. **Tests**, in `providers/credentials.test.ts`:
   - Keep the cross-process test passing: one OAuth refresh, with the lock
     held through the callback.
   - Add: a process that reads in a loop while another writes never sees a
     partial or empty file.
   - Add: a lock left by a killed process is taken over within the stale
     window. Leave `proper-lockfile`'s own timing to that library.
6. **Docs:** in `docs/architecture.md` → **Credentials stay on the
   server**, say that only writes lock, that writes replace the file with a
   rename, and that a dead process's lock expires in 5s. The format of
   `auth.json` doesn't change, so there's no migration and `docs/storage.md`
   stays as it is.

Risk: this changes how credentials are written, in a security-sensitive file.
Review the commit by itself, and check after the change that `auth.json` is
still mode `0600`.

Expected: `recovery.test.ts` 34.5s → ~5s. Backend wall time drops to the next
slowest file, about 17s.

### 1.2 Missing-folder poll (~10s)

`src/fs/missing-folders.ts` polls every `POLL_MS = 10_000`. The worktree
"folder deleted by hand" step waits for that poll.

- Make the interval a `createServer` option and pass it through `ServerInfo`
  as a constant, the same way `fetchModelCatalogs` works. Tests set it to
  ~50ms. Production keeps 10s.
- `followMissingFolders` is shared by projects and worktrees, so both get it.

Expected: `worktrees.test.ts` 17.4s → ~7s.

### 1.3 Gated faux answers instead of slow streams

Many tests need a run in progress, so they stream slowly: 1, 2 or 4 tokens/s,
or the default 40 tokens/s with a long sentence. That is a guess about
timing. It costs seconds, and it gets flaky under load. My run of both
suites at once timed out in `updates.test.ts` for this reason.

Add a gate to `test/support/workers.ts`:

- `workerFixture({ gated: true })` writes a faux `FauxResponseFactory` into
  `providers/registry.ts`. The factory polls for a release file in the
  temporary home every 10ms and returns its message once the file exists.
  A file works because the worker is a separate process.
- The fixture returns `f.release(n?)`, which writes the file for answer `n`.
- Change the default to `tokensPerSecond: 0`, which faux treats as no delay,
  and a short answer. Tests that need a run in progress ask for a gate.

Migrate these tests:

| Test                                                  | Today                       |
| ----------------------------------------------------- | --------------------------- |
| `workers/busy.test.ts`                                | 1 tok/s + 1.3s sleep        |
| `updates/resume.test.ts`                              | 2 tok/s                     |
| `updates/tool.test.ts` (base change)                  | 4 tok/s                     |
| `updates/updates.test.ts` (base change)               | 1 tok/s                     |
| `worktrees/conversations.test.ts` (busy conversation) | 1 tok/s                     |
| `workers/recovery.test.ts`                            | default 40 tok/s, long text |
| `conversations/conversations.test.ts`                 | default + 200ms sleep       |
| `chat/admissions.test.ts`, `chat/chat.test.ts`        | default 40 tok/s            |

`busy.test.ts` also gets `idleMs: 50` and a 200ms wait instead of 300 and
1.3s, because it has to let several idle timeouts pass.

### 1.4 Other fixed sleeps

- `voice/voice.test.ts:193` `setTimeout(1_000)`: wait for the event instead,
  or lower the idle time it is waiting out.
- `server.test.ts`, `tree.test.ts`, `search/feed.test.ts`,
  `worktrees.test.ts`: 20–50ms polling loops. Replace them with `until` on a
  Chord value where there is one. Leave them where there isn't; they cost
  little.

### 1.5 Split the files that set the wall time

After 1.1–1.4, measure again. If one file is still far above the rest, split
it so its tests run in parallel processes. Likely candidates:

- `updates/updates.test.ts` (7 tests, each builds plugins) → `apply.test.ts`
  and `refusals.test.ts` (see 2.1).
- `worktrees/worktrees.test.ts` (8 tests) → `create.test.ts` and
  `remove.test.ts`.

Don't split files that are already under ~4s. Each extra file costs ~0.3s of
CPU to start `tsx`.

### 1.6 Timeouts that fail loudly

Tests set their own timeouts of 15–60s, which hides slow waits. After 1.1–1.5:

- Pass `--test-timeout=15000` in `apps/backend/package.json` and remove the
  per-test `timeout` options, except `facets.test.ts`, which builds every
  plugin.
- The timeout guards against hangs; it isn't a budget. A test that runs into
  it gets its wait fixed, never a larger timeout.
- Add `npm run test:times -w @alex/backend`, a small script that runs each
  file alone and prints them slowest first. It reports and doesn't fail. Use
  it when the suite feels slow, not in every run.

### 1.7 Web runner (optional)

Vitest reports ~0.7s to gain with `isolate: false`. Try it. Keep it only if
every file still passes when run in any order; `conversation-tool.test.tsx`
uses `vi.mock`, which can leak between files. Skip this if anything flakes,
because 0.7s isn't worth it.

Tried without isolation after the web cuts. Three shuffled runs passed
(seeds 17, 51 and 89), but durations ranged from 1.1s to 1.8s versus about
1.2s with isolation. Keep isolation: no consistent gain justifies adding
risk from global changes and mocks.

## Phase 2: cut and merge

Rule for each cut: before deleting a test, list its assertions and check that
another test, or the type checker, covers each one you want to keep. Put that
check in the commit message.

### 2.1 Backend: restarts and updates (4 tests cover one path)

Restart with resume is tested four times:

- `updates/supervisor.test.ts`: the supervisor passes the resume list (0.9s,
  no workers).
- `updates/updates.test.ts`: "base changes restart through the supervisor,
  with the running conversations".
- `updates/tool.test.ts`: "a base change restarts Alex, and the conversation
  continues on the new server".
- `updates/resume.test.ts`: "a restarted server wakes the conversations that
  ran, and their runs finish".

Keep `supervisor.test.ts` and the `tool.test.ts` test, which goes through
`apply_changes`, the supervisor, and resume. Add the one assertion it lacks
from `resume.test.ts`: the woken run finishes and its answer is in the
transcript. Delete the other two.

Apply tests overlap in the same way:

- Merge "the agent applies a plugin edit with apply_changes" (`tool.test.ts`)
  into "plugin edits go live on the server and in running workers"
  (`updates.test.ts`). Drive that apply through the tool, which covers both.
- Merge the three refusal tests into one test that shares a server: "a plugin
  that fails to build…", "a removed plugin stays pending…", and "base changes
  without a supervisor are refused…".

Result: about 11 tests → 6, and about 15s less CPU.

### 2.2 Backend: worktrees

- Merge "a git branch based on a remote ref has no upstream" into
  "create checks out a new git branch…", which uses the same fixture.
- Merge "rollback removes only a checkout exactly as git made it" and
  "startup keeps a finished checkout, prunes a half-made one…" into one
  recovery test.
- Leave the removal and admission tests alone. They guard deleting the
  owner's files.

Result: 8 → 6 tests.

### 2.3 Backend: small merges

These files are fast, so the gain is less upkeep, not time:

- `search/db.test.ts` (one assertion about the schema version) → merge into
  `search/catalog.test.ts`.
- Kept `providers/registry.test.ts` and `providers/models.test.ts` separate.
  The registry test uses the real offered providers, the model test uses a
  service with injected auth and direct model access, and the plugin test
  replaces the registry and exercises owner RPC. They cannot share that
  fixture without obscuring what each tests.

### 2.4 Backend: keep as they are

These protect Alex against breaking itself or losing data. Speed them up, but
don't cut them:

- stored data and migrations: `server.test.ts` "the host store and owner
  sessions survive a restart", `search/db`, every `storage.md` migration
  test
- `workers/*`: crashes, the restart policy, idle stop, reload
- `chat/admissions.test.ts`: Durable admissions
- `providers/credentials.test.ts`: the cross-process OAuth refresh
- `server/owner-access.test.ts`, `server/config.test.ts`: security
- `updates/supervisor.test.ts`, `updates/facets.test.ts`

### 2.5 Web: what to keep

Keep pure-logic tests. They are fast, stable, and reach edge cases nothing
else reaches:

`reconnect`, `outbox`, `reconcile`, `draft-sync`, `conversation-start`,
`transcript-loader`, `selectors`, `branch-tree` (logic), `voice/machine`,
`voice/session`, `speech-text`, `files-cache`, `optimistic`, `page-update`,
`commands`, `snippet`.

Shrink some of them to table-driven tests. Same coverage, fewer lines:

- `composer/tokens.test.ts`: 14 tests → 4 tables (`atToken`,
  `applyFileCompletion`, `referenceSegments`, slash commands).
- `providers/model-selection.test.ts`: 8 → 2. One table for
  `resolveChoice`. Delete "clamps like pi-ai, including empty lists", which
  tests pi-ai, not Alex.
- `voice/machine.test.ts`: leave it at 11 tests. Each one is a different
  timing case.

### 2.6 Web: component tests to cut

Component tests that check markup break whenever the UI changes and catch
little. For each, keep the one behavior that would hurt if it broke, and
delete the rest:

| File                                          | Now | Keep | What stays                                                  |
| --------------------------------------------- | --- | ---- | ----------------------------------------------------------- |
| `conversation-tool.test.tsx`                  | 8   | 2    | script failures open by default; artifact writes link out   |
| `model-thinking-picker.test.tsx`              | 5   | 2    | Enter picks the highlighted model; Escape discards thinking |
| `shortcuts.test.tsx`                          | 1   | 0    | covered by the picker test's "opens from the composer"      |
| `folder-browser.test.tsx`                     | 3   | 1    | a listing failure disables Add, and reopening recovers      |
| `worktree-settings.test.tsx`                  | 3   | 1    | asks again with new numbers when the worktree changed       |
| `worktree-choice.test.tsx`                    | 2   | 1    | defaults to the current git branch and `alex/<short>`       |
| `project-settings.test.tsx`                   | 1   | 0    | a list and a remove button; the backend covers removal      |
| `delete-settled-conversations.test.tsx`       | 1   | 1    | destructive: requires confirmation                          |
| `branch-tree.test.tsx` (component)            | 2   | 0    | the logic test in `features/conversations` covers moving    |
| `artifact-panel.test.tsx`                     | 2   | 1    | full screen keeps the same frame (no reload)                |
| `artifact-card.test.tsx`                      | 1   | 0    | lazy loading is a detail; the panel test covers the frame   |
| `hands-free-bar.test.tsx`                     | 1   | 1    | shows the transcript and lets the owner cancel              |
| `highlighter.test.tsx`                        | 1   | 0    | rendering detail                                            |
| `panel-navigation.test.tsx` + `panel.test.ts` | 6   | 3    | merge into one file                                         |
| `use-cached-query.test.tsx`                   | 2   | 1    | an older answer that arrives late is dropped                |
| `files/patch.test.ts`                         | 1   | 1    | counts hunk lines, not headers                              |

Approved by the owner on 2026-11-20.

The current baseline had grown to 39 files and 137 tests. After the cuts,
33 files and 105 tests run. The voice timing cases added since the plan
stay covered. The cached-query component scenario now checks the late
answer as planned and retains the failed-refresh assertion.

## Phase 3: keep it lean

Rules for `AGENTS.md` → **Tests**, which replace or extend the bullets there:

- A change adds at most one test for each behavior a user can see. Extend
  the existing scenario for that area before you write a new test.
- Don't test markup or styling. A component test checks one behavior that
  would hurt if it broke: a destructive action, keyboard selection, or
  keeping state.
- A bug fix gets a test only when the bug could come back silently and
  would cost something: lost data, a stuck restart, or a security hole.
- No waits on real clocks. Use the faux gate, `until` on a Chord value, or an
  interval option.
- Never make the suite faster by weakening it: no deleted assertions, skipped
  tests, larger timeouts, or tests moved out of `npm test`. A test may be
  removed only when the commit names what still covers each behavior it
  checked.
- Don't test libraries (pi-ai, Chord, git) directly. This is already a rule;
  keep it.

Update `docs/architecture.md` → **Tests run real processes**: the gate, the
fast default answers, the poll option, and the 15s default timeout.

## Order of commits

Each commit passes `format:check`, `typecheck`, `test`, and `build`, and
touches no stored data, so no migration is needed. Say so in each message.

1. Stale credentials lock (1.1). Product fix plus measurement. Highest gain.
2. Missing-folder poll option (1.2).
3. Faux gate, fast default answer, migrate slow tests, remove sleeps
   (1.3–1.4).
4. Measure. Split files if needed (1.5). Default timeout and `test:times`
   (1.6).
5. Backend merges (2.1–2.3).
6. Web: tables and cuts (2.5–2.6). Try `isolate: false` (1.7).
7. Rules and docs (Phase 3).

After commit 3, measure again and update the baseline table. Use the new
numbers to decide whether 1.5 is still worth doing; they're information, not
a pass or fail.

## Risks

- **Less coverage of self-updates.** Alex applies changes to itself, and a
  broken apply can strand the owner. Phase 2.1 keeps one test for each
  apply path: plugin, web, base and restart, and refusal. Don't go below that.
- **The gate hides streaming bugs.** Keep one test that streams with
  `tokensPerSecond > 0`: `chat/paging.test.ts` (live window trimming) does.
- **The lock fix changes credential handling.** It's a product change in a
  security-sensitive file, so it needs its own commit and review.

## Open questions for the owner

None.

Decided:

- Lock fix (1.1): only writes lock, writes replace the file with a rename,
  and the stale window drops to 5s while writers still wait up to 30s.
- Web cuts (2.6): approved.
- No numeric targets: an agent could meet them by weakening the suite. See
  [Goal](#goal) and the rules in Phase 3.
