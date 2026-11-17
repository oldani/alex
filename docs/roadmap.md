# Roadmap

Work happens in this order unless the owner changes it. Each product item needs
an owner-approved spec, and it lands as its own tested commit. Paths that start
with `../pi/` point into the pi checkout that the
[repository rules](../AGENTS.md#pi-packages) describe.

## Hot reload

The owner applies backend plugin changes without a restart, through
**Settings → Developer → Apply changes** or `npm run reload`. The work is done
when these hold:

- Saving a file alone reloads nothing.
- Apply builds the changed plugins and rolls them out to the server, then to
  each running worker. A conversation keeps streaming unless its own plugin
  changed.
- The result lists each host, including partial failures. A plugin that fails
  keeps its old code on that host and stays marked as changed.
- A change to base code or dependencies shows **Restart needed** instead.
- A reload request without the owner-key proof gets 401.

One decision is open. A provider login can last ten minutes. Either a reload of
the providers plugin cancels the login with a message to retry, or login moves
to base code.

The planned commits are:

1. `feat(reload): apply plugin changes across server and workers`. The
   coordinator lives in base code, so that reloading the developer plugin can't
   replace it during a rollout.
2. `feat(web): developer settings with apply changes`.
3. `test: every plugin builds as a facet`.

For reference, see these files under `../pi/packages/chord/`:
`src/node/plugins/README.md`, section 21 of `docs/design.md`, and the examples
`33-reload.ts`, `36-plugin-failures`, and `43-rollout`. p2's version is in
`../pi/apps/p2/src/hosts/dev.ts` and `../pi/apps/p2/scripts/reload.mjs`.

## Product features

The Durable examples named below are in
`../pi/packages/durable/test/examples/`.

1. **Compaction controls.** Automatic compaction already runs with Durable's
   defaults. Add `/compact [instructions]`, a cancel action, a divider in the
   transcript, a **Summarizing…** state, and a failure banner with **Retry**.
   See `24-compaction.ts`.
2. **Fork and reset.** Fork copies a conversation up to an entry into a new
   conversation and worker. `/reset [handoff]` clears the context. Fork copies
   the artifact versions whose `callId` belongs to an entry at or before the
   fork point, with their `artifacts` rows; later ones stay with the original.
   See `../pi/apps/p2/plugins/sessions/`.
3. **Subagents.** Foreground subagents come first, nested in tool cards, then
   background ones. They live in the parent's worker. See
   `21-subagent-foreground.ts` and `22-subagent-background.ts`.
4. **Plan mode and approvals.** Only read-only tools run until the owner
   approves. Chosen tools ask for approval, tests run after edits, and
   **Continue** appears at the turn limit. See `26-plan-mode.ts` and
   `44-approval-gate.ts`.
5. **Git branches and worktrees.** Branch selection refuses a dirty tree.
   Worktrees live in `<ALEX_HOME>/worktrees/<id>`. Deleting a worktree never
   drops unmerged work without confirmation.
6. **Terminal.** `!cmd` adds the output to the context, and `!!cmd` only shows
   it. An xterm.js terminal runs on a worker PTY. See
   `../pi/apps/p2/plugins/terminals/`.
7. **Remote SSH projects.** Projects on other machines run through pi-env's
   `RemoteExecutionEnv`. See `../pi/apps/p2/docs/remote-envs.md`.
8. **Uploads.** Images go inline to models that accept them. Alex lists other
   files by path. See `../pi/apps/p2/plugins/files/`.

## Later, in no order

- Artifacts, next steps: page errors sent back to the agent with the owner's
  next message, saved page state through a `postMessage` bridge, selections
  that go with the next message, and agent checks such as screenshots. p2's
  `../pi/apps/p2/plugins/artifacts/` has each.
- Telemetry with traces from the browser to the worker.
- Backup through `@earendil-works/chord/sync`.
- An agent tool that applies plugin changes after an approval.
- Guests and sharing.

## Checks that have never run

Automated tests cover the backend and the web logic. Nobody has yet run these
checks:

- A physical phone, for the keyboard, safe areas, touch, and installed mode.
- Real accounts for each provider, including OpenRouter's pasted redirect and
  the xAI and Meta device codes.
- A real HTTPS proxy, such as Tailscale Serve.

When you run one, note the commit, the browser, the device, and the result in
the commit message.
