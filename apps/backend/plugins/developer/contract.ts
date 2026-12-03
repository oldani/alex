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
  outcome: oneOf(["applied", "removed", "failed"] as const),
  /** Build errors as `file:line:column: message`, or a host's error. */
  errors: opt(arr(str())),
});
/** What applying changes did (`src/hosts/updates.ts`). */
export const applyResultSchema = union([
  /** Nothing changed since this server started or last applied. */
  obj({ kind: lit("current"), startedAt: num() }),
  /** Base code changed, and no supervisor runs this server to restart it. Nothing was applied. */
  obj({ kind: lit("refused"), check: lit("supervisor") }),
  /** A plugin failed to build. Nothing was applied. */
  obj({
    kind: lit("refused"),
    check: lit("plugins"),
    plugins: arr(pluginOutcome),
  }),
  /** A command failed; nothing was applied. `output` is the tail of its output. */
  obj({
    kind: lit("refused"),
    check: oneOf(["typecheck", "web"] as const),
    output: str(),
  }),
  /**
   * `web`: a new web build is served. `restartRequested`: the supervisor was asked to replace the server once the
   * answer is sent; the new server loads every plugin from disk.
   */
  obj({
    kind: lit("applied"),
    web: bool(),
    plugins: arr(pluginOutcome),
    restartRequested: bool(),
  }),
]);
export type ApplyResult = Static<typeof applyResultSchema>;
export type PluginOutcome = Extract<
  ApplyResult,
  { kind: "applied" }
>["plugins"][number];

/** What the `owner` tick gives `Developer`. */
export const DEVELOPER_OWNER = ["webBuild"] as const;
/**
 * Alex applying its own changes: the web build pages should run, for owners, and applying changes, for the agent of
 * a conversation that works on Alex's checkout.
 */
export const Developer = remote("alex.developer", {
  // 6: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 6,
  params: {},
  hostAddress: serverHost,
  /** `webBuild`: the entry script the served `index.html` loads; `null` without a build. */
  state: { webBuild: nullable(str()) },
  methods: { apply: method(obj({}), applyResultSchema) },
  ticks: {
    owner: { gives: DEVELOPER_OWNER },
    worker: { gives: ["apply"] },
  },
});
