# Architecture

Alex runs a coding agent on the owner's computer and serves a Solid web app.
The server owns shared state. Each active conversation runs in a separate
worker process, so the sidebar and search can read data without starting an
agent. [Behavior](behavior.md) describes what the owner sees, by area.

## The server routes requests and owns shared state

The browser opens one cookie-authenticated Chord WebSocket at `/chord`.
[`server.ts`](../apps/backend/src/server.ts) routes conversation contracts to
their workers over IPC. The server keeps the catalog, projects, and settings in
`server/store.sqlite`. The `search` plugin reads `server/search.sqlite`, which
it can rebuild from worker history.

Owner-only views use a separate `owner:<device>` principal for each browser.
Chord revokes views by principal, so signing out one device leaves the other
devices connected. Worker reports take their conversation ID and generation
from the worker principal. The server ignores reports from older generations.

## Workers own conversations and runs

Each worker has a Chord store at `workers/conversation/<id>/store.sqlite`.
Durable uses that store for conversation history and runs. The worker waits
for `HarnessConfig` and loads its plugins before it resumes Durable, so
replay can find the tools and providers it needs. An idle worker can exit
without losing conversation state. Chord closes the worker link and settles
queued server-store commits before publishing a worker exit.

The [`chat` plugin](../apps/backend/plugins/chat) exposes conversation-wide
state through `Chat` and branch history through `Transcript`. The browser
outbox retries `Chat.send` with the same request ID, so a dropped reply does
not admit the message twice. The worker stores the draft so it follows the
owner between devices.

`alex.branches` records the branches and which one receives the next message.
Conversation 1 holds the shared metadata in `alex.conversation`, even when
another branch is current. A branch switch changes the transcript and the
context for the next turn. It does not change files. Every branch shares the
conversation's `cwd`.

The [`worktrees` plugin](../apps/backend/plugins/worktrees) gives a
conversation its own Git checkout.

The `files` plugin reads Git state. It writes to the folder or `.git` only
when the owner acts in the panel, never during an agent's tool rounds. The
server keeps one watcher per project for every preview of it.

## Plugins define features and contracts

Each feature lives in `apps/backend/plugins/<feature>/`. Its `contract.ts`
defines the API. Its `server.ts` and `worker.ts` facets run on the hosts that
own the feature's state. A plugin can have either facet or both.

A contract that owners and workers share grants each audience its members
through `owner` and `worker` ticks, admitted by principal (`grantBy`); the
factory returns every member, with `notGranted` for the ones its principal never
gets, and callers narrow references with `granted` or `expectGranted`. An
owner-only contract has no ticks: its factory checks the principal.

Chord builds the facets with esbuild. A plugin imports `@alex/app/v1`, its
declared host packages, its own files, and another plugin's `contract.ts`,
nothing else of another plugin; a lint rule in `oxlint.config.mts` enforces
it. Host wiring (`src/server.ts`, `src/hosts/updates.ts`) may import a
plugin's contract; no other code in `src/` imports a plugin. The web app
imports contracts, plus two pure modules: `reviews/prompt` and
`artifacts/frame`. Code that several plugins need, such as the Git helpers,
file search, and the `ProjectData` contract, lives in `@alex/app/v1`.
Node built-ins come from `node:*` directly. Changing `@alex/app/v1` restarts
the server instead of reloading a plugin. Workers read
`HarnessConfig` and `Extensions` at each use, so a new turn can use updated
settings without a restart.

## Alex updates itself

Saving a file does not apply a change. Only conversations in the running
checkout get `apply_changes`, and the tool applies the whole checkout,
including edits from other conversations. A separate worktree does not get
the tool.

[`updates.ts`](../apps/backend/src/hosts/updates.ts) builds changed plugins,
runs `npm run typecheck`, and stages a new web build if needed before it
changes what runs. It publishes web assets before `index.html`, then reloads
changed plugins or asks the supervisor to restart the server if base code
changed. A plugin that fails to load keeps its old code on that host.

Open pages reload when `Developer.webBuild` changes. On restart, the server
starts the workers that were starting or running, and Durable resumes their
runs. An interrupted tool call can replay only if the tool is replay safe.
See [Change Alex with Alex](operations.md#change-alex-with-alex) for the
workflow.

## Owner access is full access

An owner can run tools on the host. Alex is not a multi-user sandbox. It
listens on loopback and supports remote access through an HTTPS proxy.
Chord checks requests against the allowed hosts, and data routes deny access
by default.

`auth.json` is the only source of provider credentials. Workers use the
credentials locally to call providers, but credentials do not cross Chord
links to browsers. Only writes lock: `FileCredentials.modify` holds the
cross-process lock through OAuth refresh so two workers cannot refresh the
same token at once. Writers replace the file with an atomic rename, so
readers see a complete file without locking. Provider refresh warnings are tied
to the OAuth tokens that failed, rather than the provider forever. Reloading
changed credentials (including a successful refresh by a worker) clears the
warning; a metadata-only auth check with unchanged tokens does not. A dead writer's lock expires
after five seconds; other writers can wait up to 30 seconds for a live one.

## MCP servers

The [`mcp` plugin](../apps/backend/plugins/mcp) connects conversations to
Model Context Protocol servers through `@earendil-works/pi-mcp`, as p2 does.

One supervisor on the server owns every MCP process and connection; workers
never start a server or hold a credential. An instance is one process or
connection, identified by a hash of its server, its owner and its
configuration. A command runs once per conversation, started in the
conversation's folder (also its MCP root), unless it's shared: then one process,
started in the home folder, serves every conversation and runs while the server
is on. A URL is shared by default. Editing a server replaces its instances, and
turning it off stops them; editing only its description updates what running
instances show without a restart. A crashed or dropped instance reconnects with
backoff (1 s doubling to 60 s), keeping its tools listed meanwhile.

A conversation's worker leases its folder through its `Mcp` view; the lease
starts the instances it uses. Each call names the worker's generation and
incarnation: a newer generation takes the lease over, and an older one's calls
are refused. The view lingers 30 seconds after its worker lets go of it, then
its lease ends and its own processes stop. A first message waits up to 15
seconds for the conversation's servers to list their tools.

Tools are reachable only from code mode (`callers: ["tools"]`): each server is
a code mode namespace, `mcp__<server>`, described by its configured
description or the first line of its instructions, and scripts find its
tools, named `mcp__<server>__<tool>`, with `searchTools()`. An interrupted call
isn't repeated after a restart. Each tool is bound to the instance that listed
it: once an edit replaces that instance, its calls are refused rather than sent
to the new one.

Secrets stay on the server. The owner's view lists environment variables and
headers by key; an edit that leaves a value empty keeps the stored one, except
a header whose server moved to another origin, which must be entered again. An
HTTP server without an `Authorization` header signs in with OAuth when it
answers 401: from a loopback page, the browser returns to a loopback callback;
from another allowed origin, to that origin's `/mcp/callback`. Pasting the
final redirect URL always works. Sign-in works from the saved configuration,
also for a server that's off or not running. Tokens live in the `oauth_tokens`
table; sign-in flows live in memory. Signing out, removing or editing a server
fences its credentials: an exchange or refresh still running saves nothing.

## Reviews

The [`reviews` plugin](../apps/backend/plugins/reviews) lets a new conversation
review another conversation's work.

Only review conversations get the `report_review` tool. It sends the report
(open and fixed findings) to the reviewed conversation as a message, which
starts a turn there, or runs after its current turn. The server admits and
counts each tool call's report once, so a replay after a restart sends
nothing twice. A review row counts only when the start that wrote it also
created its conversation, so a refused start never turns another conversation
into a review.

## Artifacts

The [`artifacts` plugin](../apps/backend/plugins/artifacts) stores each
version as an immutable snapshot in the worker. HTML previews run in sandboxed
frames with an opaque origin. The sandbox keeps preview code away from the
app's DOM and session, but it does not block outbound HTTPS requests.

## Voice runs in a local helper

The [`voice` plugin](../apps/backend/plugins/voice) streams audio between the
browser and a macOS helper. A separate process lets Alex reclaim the model
memory when the helper exits and keeps a Core ML crash from taking down the
server. Only submitted transcriptions become conversation history.

## Tests run real processes

Most backend tests in `apps/backend/test/` run the server and conversation
workers with pi-ai's faux provider. Fixture answers are short and immediate
by default. Tests that need a run to stay busy gate selected answers on a
release file shared with the worker process. The explicit rollout test also
waits for the provider to reach the gate, then checks that the new code
runs in the same worker without interrupting the answer. Backend tests
default to a 15-second timeout; the all-facets build has its own limit. Run
`npm run test:times -w @alex/backend` to time each file in isolation.
Tests that make workers fail collect the host's and workers' errors
(`failures` in `workerFixture`) instead of printing them, so printed errors
are real.
Web tests sit beside the code they cover, focusing on logic and behaviors
such as keyboard selection, destructive confirmation, and keeping state.
There is no separate browser end-to-end suite: the backend already
exercises the real server and workers, and web tests exercise the client
behaviors at their own boundaries.

[Storage](storage.md) lists persisted data and migration rules.
[Configuration](configuration.md) lists runtime settings and files in
`ALEX_HOME`.
