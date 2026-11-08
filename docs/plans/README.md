# Plans

[`agent-harness.md`](agent-harness.md) is the overview: goals, decisions,
architecture. Each phase has its own plan, written so an agent can pick it up
and work through it without extra context.

| Phase | Plan                                                   | Depends on | Status                                               |
| ----- | ------------------------------------------------------ | ---------- | ---------------------------------------------------- |
| 0     | [Foundations](phase-0-foundations.md)                  | —          | Implemented; phone verification pending              |
| 1     | [Providers](phase-1-providers.md)                      | 0          | Implemented; real-account/phone verification pending |
| 2     | [Projects](phase-2-projects.md)                        | 0          | Implemented; phone verification pending              |
| 3     | [Composer and conversations](phase-3-conversations.md) | 1, 2       | In progress                                          |
| 4     | [Context features](phase-4-context.md)                 | 3          | Not started                                          |
| 5     | [Parity and beyond](phase-5-parity.md)                 | 4          | Not started                                          |

Phases 1 and 2 are independent and can run in parallel. Update the status
column when a phase starts and when its definition of done is met.

## How to work on a phase

1. Read `agent-harness.md`, then the phase plan in full, then the references
   it lists. The pi source is at <https://github.com/earendil-works/pi>; clone
   it into a scratch directory outside this repo to read it.
2. Work through the tasks in order. Each task lists what to build and how to
   check it. Commit after each task that leaves the build green.
3. When a task names an API from a pi package, check it against the
   installed version (`node_modules/@earendil-works/*`) before using it. The
   packages are experimental; if the API differs from the plan, follow the
   package and note the difference in the plan's "Notes" section.
4. If a decision in the plan turns out wrong, stop and raise it instead of
   working around it.
5. Finish with the phase's definition of done.

## Rules for every phase

- **Mocks are not a reference.** The current web prototype
  (`apps/web/src/features/workspace/*`, `pages/*`, `components/*`) shows the
  intended look and shortcuts, not the data model or API. Design from the pi
  packages. Delete each piece of mock code in the same change that replaces
  it.
- **Conversations, not threads.** New code, routes, and UI text say
  "conversation". Rename old code when you touch it.
- **Only `apps/backend/src/agent/` imports `@earendil-works/pi-durable`.**
  Other backend code calls its exported functions.
- **Validate at the boundary.** HTTP bodies, WebSocket messages, settings
  values, and file contents are parsed once where they enter; internal code
  trusts its types. Use `@earendil-works/pi-schema` for JSON Schemas.
- **Wire types live in `packages/protocol`** (types only, no runtime code), so
  the backend and web app can't drift. Each runtime schema that validates a
  wire type is checked against it at compile time:
  `true satisfies Equals<Static<typeof schema>, WireType>`.
- **Tests:** backend tests use `node:test` + `tsx`, Fastify `inject` /
  `injectWS`, a temporary `ALEX_HOME`, and pi-ai's faux provider. Never call
  real model APIs in tests. Web logic that isn't UI (stores, reducers, parsers)
  gets Vitest tests.
- **Formatting and linting:** run `npm run format` after changes, using the
  root Biome configuration for all supported files, including Markdown
  documentation. Never format generated files, dependency lockfiles, or the
  vendored shadcn components.
- **Checks before every commit:** `npm run format:check`, `npm run typecheck`,
  `npm test`, `npm run build`.
- **Docs:** update the root `README.md` and `apps/web/README.md` when commands,
  configuration, or behavior change.
