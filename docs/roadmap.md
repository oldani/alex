# Roadmap

Independent packages that close the gap with pi, roughly in priority order.
For each one: read the listed durable example or README, check the installed API,
add protocol types, errors, and tests (faux provider), and put new durable
extensions in `apps/backend/src/agent/extensions/` (installed in `registry.ts`).

1. **Compaction**: auto with pi's defaults (`reserveTokens: 16384`,
   `keepRecentTokens: 20000`). Add `POST …/compact` and `/compact`. Render the
   `pi.compaction` divider, live "Summarizing…", and a failure banner with Retry.
   Ref: example `24-compaction.ts`.
2. **Settings → General**: retries, `toolExecution`, steering and follow-up
   modes, compaction, `afterFailedRun`, `maxTurns`, and theme (move it out of
   localStorage). All live without restart.
3. **Fork, branches, reset**: `conversation.fork(entryId)` from any message
   ("Fork of …"). Remove a scratch folder only when no live conversation uses
   it. Add a branches panel from `ConversationRecord.parent` and
   `/reset [handoff]`. Ref: `02-forks.ts`.
4. **Codemode**: `createCodemodeExtension`. Render nested calls from
   `pi.live.nestedTools`.
5. **Subagents**: foreground (example 21) with the child transcript nested,
   then background (22).
6. **Plan mode, tests after edits, turn limits**: examples 26, 32, 33.
7. **Git checkout and worktrees**: switch branch before the first message
   (refuse when dirty). Optional `<ALEX_HOME>/worktrees/<uuid>`. Never
   silently delete unmerged work.
8. **Integrated terminal**: `openTerminal` + xterm.js, and `!command` in the
   composer.
9. **Remote SSH workspaces**: a `hosts` table, host-key accept flow, and
   `RemoteExecutionEnv` per project.

Risks: `durable.sqlite` only grows (fallback: one database per conversation
tree). Revisit hand-rolled socket vs. a full Chord host if views get complex.
