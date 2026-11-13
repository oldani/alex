# Roadmap

Work happens in this order unless the owner changes it. Each product item needs
an owner-approved spec before implementation and lands as its own tested commit.
There is no planned Playwright suite.

Paths that start with `../pi/` point into the pi checkout described in
[repository rules](../AGENTS.md#pi-packages).

## Hot reload

The owner applies backend plugin changes without a restart, through
**Settings → Developer → Apply changes** or `npm run reload`.

Done means:

- Saving a file alone reloads nothing.
- Apply builds the changed plugins and rolls them out to the server, then to
  each running worker. A conversation keeps streaming unless its own plugin
  changed.
- The result shows each host, including partial failures. A plugin that fails
  keeps its old code on that host and stays marked as changed.
- Base-code and dependency changes show **Restart needed** instead.
- A reload request without the owner-key proof returns 401.

Open decision: a provider login can last ten minutes. Either a providers reload
cancels the login with a retry message, or login moves to base code.

Planned commits:

1. `feat(reload): apply plugin changes across server and workers`. The
   coordinator lives in base code, so reloading the developer plugin can't
   replace it mid-rollout.
2. `feat(web): developer settings with apply changes`.
3. `test: every plugin builds as a facet`.

References: Chord's `src/node/plugins/README.md`, section 21 of
`docs/design.md`, and examples `33-reload.ts`, `36-plugin-failures`, and
`43-rollout` under `../pi/packages/chord/`. p2's version is
`../pi/apps/p2/src/hosts/dev.ts` and `../pi/apps/p2/scripts/reload.mjs`.

## Product features

Durable examples live in `../pi/packages/durable/test/examples/`.

1. **Compaction controls.** Automatic compaction already runs with Durable's
   defaults. Add `/compact [instructions]`, a cancel action, a divider in the
   transcript, a **Summarizing…** state, and a failure banner with **Retry**.
   See example `24-compaction.ts`.
2. **General settings.** Expose retries, tool execution, steering and follow-up
   modes, compaction, and `maxTurns` in **Settings → General**. Move the theme
   to a server setting, and keep the `localStorage` copy to avoid a flash.
3. **Fork and reset.** Fork copies a conversation up to an entry into a new
   conversation and worker, with its own scratch folder if it has no project.
   `/reset [handoff]` clears context. See `../pi/apps/p2/plugins/sessions/`.
4. **Subagents.** Foreground subagents first, shown nested in tool cards, then
   background ones. They live in the parent's worker and have no catalog rows.
   See examples `21-subagent-foreground.ts` and `22-subagent-background.ts`.
5. **Plan mode and approvals.** Read-only tools until the owner approves,
   approval prompts for chosen tools, tests after edits, and **Continue** at the
   turn limit. See examples `26-plan-mode.ts` and `44-approval-gate.ts`.
6. **Git branches and worktrees.** Branch selection refuses a dirty tree.
   Worktrees live in `<ALEX_HOME>/worktrees/<id>`, and deleting one never drops
   unmerged work without confirmation.
7. **Terminal.** `!cmd` adds output to context and `!!cmd` only shows it. An
   xterm.js terminal runs on a worker PTY. See `../pi/apps/p2/plugins/terminals/`.
8. **Remote SSH projects.** Projects on other machines through pi-env's
   `RemoteExecutionEnv`. See `../pi/apps/p2/docs/remote-envs.md`.
9. **Uploads.** Images go inline to models that accept them. Other files are
   listed by path. See `../pi/apps/p2/plugins/files/`.

## Later, unordered

- Telemetry with browser-to-worker traces.
- Backup through `@earendil-works/chord/sync`.
- An agent tool that applies plugin changes behind an approval.
- Guests and sharing.

## Verification gaps

Automated tests cover the backend and web logic. These checks have never run:

- A physical phone: keyboard, safe areas, touch, and installed mode.
- Real accounts for each provider, including OpenRouter's pasted redirect and
  the xAI and Meta device codes.
- A real HTTPS proxy such as Tailscale Serve.

When you run one, note the commit, browser, device, and result in the commit
message.
