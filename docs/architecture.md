# Architecture

Alex runs a coding agent on the owner's computer and serves a Solid web app.
[Behavior](behavior.md) lists what the owner sees.

## Three kinds of process run Alex

- The server, in [`server.ts`](../apps/backend/src/server.ts), routes the
  browser's single Chord WebSocket at `/chord`, which uses cookie auth. The
  server owns shared state in `server/store.sqlite`: the catalog, projects,
  and settings.
- Each active conversation runs in its own worker process, with its own
  `workers/conversation/<id>/store.sqlite`. Durable keeps the conversation's
  history and runs in that store. The sidebar and search never start a
  worker.
- The voice helper is a separate macOS process. Alex gets the model memory
  back when the helper exits, and a Core ML crash can't take down the server.

## The server routes requests and owns shared state

- The server forwards conversation contracts to workers over IPC.
- `server/search.sqlite` holds derived data. The `search` plugin can rebuild
  it from worker history.
- Each browser gets its own `owner:<device>` principal. Signing out one device
  leaves the others connected.
- A worker report takes its conversation ID and generation from the worker's
  principal. The server ignores reports from older generations.

## Workers own conversations and runs

- A worker loads `HarnessConfig` and its plugins before it resumes Durable, so
  replay finds the tools and providers it needs.
- An idle worker can exit without losing state. Chord settles queued server
  commits before it publishes the exit.
- The [`chat` plugin](../apps/backend/plugins/chat) exposes `Chat`, the
  conversation-wide state, and `Transcript`, the branch history.
- The browser outbox retries `Chat.send` with the same request ID, so a lost
  reply never admits a message twice.
- The `alex.branches` doc records the branches and which branch gets the next
  message. The `alex.conversation` doc holds the shared metadata.
- Every branch shares the conversation's `cwd`. Switching branches never
  changes files.
- The `files` plugin writes to the folder or to `.git` only when the owner
  acts, never during an agent's tool rounds. The server keeps one watcher per
  project.

## Plugins hold the features

- Each feature lives in `apps/backend/plugins/<feature>/`. Its `contract.ts`
  defines the API. A `server.ts` facet, a `worker.ts` facet, or both run the
  feature. Chord builds the facets with esbuild.
- `plugins/package.json` lists every folder as a plugin. Chord names a plugin
  by its folder, such as `chat`, in reloads and errors.
- Code that several plugins share lives in `@alex/app/v1`, such as the Git
  helpers, file search, and the `ProjectData` contract. Changing
  `@alex/app/v1` restarts the server. Changing a plugin only reloads that
  plugin.
- `ConversationId` and `ProjectId` in `@alex/app/v1` brand IDs. A brand exists
  only in the types: stored data and contract fingerprints stay the same. Code
  casts a plain string to one only where an ID enters, such as a URL, a folder
  name, or a worker address.
- A contract that owners and workers share returns `notGranted` for each
  member that a principal never gets. An owner-only contract has no ticks.
  Its factory checks the principal.
- Workers read `HarnessConfig` and `Extensions` at each use, so new settings
  apply on the next turn.

## Alex updates itself

- Only conversations in the running checkout get `apply_changes`. The tool
  applies the whole checkout, including edits from other conversations.
- [`updates.ts`](../apps/backend/src/hosts/updates.ts) builds the changed
  plugins, runs the typecheck, and stages the web build. It then publishes the
  web assets before `index.html`. Last, it reloads the changed plugins or
  restarts the server.
- A plugin that fails to load keeps its old code on that host.
- Open pages reload when `Developer.webBuild` changes.
- On restart, the server starts the workers that were running, and Durable
  resumes their runs. An interrupted tool call replays only if the tool is
  replay safe.

## Owner access is full access

- An owner can run tools on the host. Alex isn't a multi-user sandbox.
- Alex listens on loopback. Remote access goes through an HTTPS proxy.
- Chord checks each request against the allowed hosts. Data routes deny
  access by default.
- `auth.json` is the only source of provider credentials. Workers use the
  credentials locally. The credentials never cross Chord links to browsers.
- Only writes to `auth.json` lock. `FileCredentials.modify` holds the
  cross-process lock through an OAuth refresh, so two workers never refresh
  the same token.
- Writers replace `auth.json` with an atomic rename, so readers don't need
  the lock.
- The lock of a dead writer expires after 5 seconds. Other writers wait up to
  30 seconds for a live writer.
- A refresh warning belongs to the tokens that failed. Reloading changed
  credentials clears the warning. A check that reads only metadata doesn't
  clear it.

## One supervisor owns every MCP server

The [`mcp` plugin](../apps/backend/plugins/mcp) uses
`@earendil-works/pi-mcp`.

- A supervisor on the server owns every MCP process, connection, and
  credential. Workers never start a server or hold a secret.
- An instance is one process or one connection. Its ID is a hash of its
  server, its owner, and its configuration.
- A command runs once per conversation, in the conversation's folder. That
  folder is also the MCP root.
- A shared command runs once, in the home folder, while the server runs.
  A URL is shared by default.
- Editing a server replaces its instances. An edit to the description only
  updates the running instances. Turning a server off stops its instances.
- A crashed instance reconnects with backoff, from 1 second doubling up to 60
  seconds. It keeps its tools listed meanwhile.
- A worker leases its folder through its `Mcp` view. Each call carries the
  worker's generation and incarnation. A newer generation takes the lease
  over, and the server refuses calls from an older one.
- The lease ends 30 seconds after the worker lets go of the view.
- A first message waits up to 15 seconds for the conversation's servers to
  list their tools.
- Only code mode can reach MCP tools. Each server is a namespace named
  `mcp__<server>`, and each tool is named `mcp__<server>__<tool>`.
- An interrupted MCP call doesn't repeat after a restart.
- Each tool belongs to the instance that listed it. After an edit replaces
  that instance, the server refuses the tool's calls.
- Secrets stay on the server. The owner sees the keys of environment
  variables and headers, but not their values.
- An edit that leaves a value empty keeps the stored value. The one exception
  is a header of a server whose origin changed. The owner must enter that
  header again.
- An HTTP server without an `Authorization` header starts OAuth when it
  answers 401. The callback goes to loopback, or to `/mcp/callback` on another
  allowed origin. Pasting the final redirect URL always works.
- Tokens live in the `oauth_tokens` table. Sign-in flows live in memory.
- Signing out, removing, or editing a server fences its credentials. An
  exchange or refresh that is still running then saves nothing.

## Reviews report back once

- The [`reviews` plugin](../apps/backend/plugins/reviews) gives the
  `report_review` tool to review conversations only. The tool sends the
  report to the reviewed conversation as a message.
- The server admits each tool call's report once, so a replay after a restart
  sends nothing twice.
- A review row counts only if the start that wrote it also created its
  conversation. A refused start never turns another conversation into a
  review.

## Artifacts run in sandboxed frames

- The [`artifacts` plugin](../apps/backend/plugins/artifacts) stores each
  version as an immutable snapshot in the worker.
- HTML previews run in sandboxed frames with an opaque origin. The sandbox
  keeps preview code away from the app's DOM and session. It doesn't block
  outbound HTTPS requests.

## Voice runs in a local helper

- The [`voice` plugin](../apps/backend/plugins/voice) streams audio between
  the browser and the helper. Only submitted transcriptions enter the
  conversation's history.

## Tests run real processes

- Backend tests run the real server and workers with pi-ai's faux provider.
  No separate browser end-to-end suite exists.
- Fixture answers are immediate by default. To keep a run busy, gate answers
  on a release file that the test shares with the worker.
- Tests that make workers fail collect the errors in the `failures` of
  `workerFixture`, so every printed error is a real one.
- The default timeout is 15 seconds. To time each file, run
  `npm run test:times -w @alex/backend`.
- Web tests sit beside their code. They cover logic and behaviors such as
  keyboard selection.

See also [Storage](storage.md) and the [README](../README.md).
