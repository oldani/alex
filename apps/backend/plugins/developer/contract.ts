import {
  arr,
  bool,
  lit,
  method,
  nullable,
  num,
  obj,
  oneOf,
  opt,
  remote,
  serverHost,
  str,
  union,
  type Static,
} from "@alex/app/v1";

const pluginOutcome = obj({
  plugin: str(),
  /** `skipped`: not applied because another plugin failed to build. */
  outcome: oneOf(["applied", "removed", "failed", "skipped"] as const),
  /** Build errors as `file:line:column: message`, or a host's error. */
  errors: opt(arr(str())),
});
/**
 * What applying changes did (`src/hosts/updates.ts`). `webSkipped`: the web build is outside this checkout
 * (`ALEX_WEB_DIST`), so web changes weren't looked for.
 */
export const applyResultSchema = union([
  /** Nothing changed since this server started or last applied. */
  obj({ kind: lit("current"), startedAt: num(), webSkipped: opt(lit(true)) }),
  /** A check failed; nothing was applied. `output` is the tail of the command's output. */
  obj({
    kind: lit("refused"),
    check: oneOf(["typecheck", "web"] as const),
    output: str(),
  }),
  /** `restarting`: the server restarts once the answer is sent. */
  obj({
    kind: lit("applied"),
    web: bool(),
    webSkipped: opt(lit(true)),
    plugins: arr(pluginOutcome),
    restarting: bool(),
  }),
]);
export type ApplyResult = Static<typeof applyResultSchema>;

/** Alex developing itself: the web build pages should run, and applying changes for a conversation's agent. */
export const Developer = remote("alex.developer", {
  version: 2,
  params: {},
  hostAddress: serverHost,
  variants: {
    owner: { state: { webBuild: nullable(str()) } },
    worker: {
      /** The repository root the server runs from. */
      state: { checkout: str() },
      methods: { apply: method(obj({}), applyResultSchema) },
    },
  },
});
