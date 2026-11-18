// Applies changes to Alex's own code: web builds, plugin rollouts, and server restarts. Base code, so that reloading
// a plugin can't replace the code that runs the rollout. Outcomes adapted from pi/apps/p2/src/hosts/server.ts (MIT).
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Host } from "@earendil-works/chord";
import type { Context } from "@earendil-works/chord/context";
import type {
  Built,
  Plugins,
  RolloutResult,
} from "@earendil-works/chord/plugins";
import {
  domainError,
  signalOf,
  type AlexPrincipal,
} from "#src/app/v1/index.ts";
import type { ConversationWorkers } from "./conversation-workers.ts";
import type { Supervisor } from "./restart.ts";

/** The repository root this server runs from. */
const CHECKOUT = fileURLToPath(new URL("../../../../", import.meta.url));
const COMMAND_TIMEOUT_MS = 10 * 60_000;
const OUTPUT_TAIL = 8 * 1024;
const WORKER_PREFIX = "conversation|";

/** What `apps/web/build-record.ts` writes to `dist/.alex-build.json`; only the fields the server reads. */
type BuildRecord = { id: string; inputs: Record<string, string> };

/** The web build record in `webDist`, or `undefined` when there is none. */
export function readBuildRecord(webDist: string): BuildRecord | undefined {
  try {
    const value: unknown = JSON.parse(
      readFileSync(join(webDist, ".alex-build.json"), "utf8"),
    );
    if (!value || typeof value !== "object") return undefined;
    const { id, inputs } = value as Partial<BuildRecord>;
    return typeof id === "string" && inputs && typeof inputs === "object"
      ? { id, inputs }
      : undefined;
  } catch {
    return undefined;
  }
}

/** Whether a file the web build read changed or is gone, or there is no build at all. */
async function webChanged(webDist: string) {
  const record = readBuildRecord(webDist);
  if (!record) return true;
  for (const [path, hash] of Object.entries(record.inputs)) {
    try {
      const bytes = await readFile(path);
      if (createHash("sha256").update(bytes).digest("hex") !== hash)
        return true;
    } catch {
      return true;
    }
  }
  return false;
}

export type CommandResult = { ok: boolean; output: string };
export type UpdateCommands = {
  typecheck(context: Context): Promise<CommandResult>;
  buildWeb(context: Context): Promise<CommandResult>;
};

/** Runs `npm args` in the checkout; the last 8 KiB of its combined output. */
function npm(args: readonly string[], context: Context) {
  return new Promise<CommandResult>((done) => {
    let output = "";
    const keep = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-OUTPUT_TAIL);
    };
    const child = spawn("npm", args, {
      cwd: CHECKOUT,
      stdio: ["ignore", "pipe", "pipe"],
      signal: AbortSignal.any([
        signalOf(context),
        AbortSignal.timeout(COMMAND_TIMEOUT_MS),
      ]),
    });
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    child.once("error", (error) =>
      done({ ok: false, output: `${output}\n${error.message}`.trim() }),
    );
    child.once("close", (code) => done({ ok: code === 0, output }));
  });
}

const npmCommands: UpdateCommands = {
  typecheck: (context) => npm(["run", "typecheck"], context),
  buildWeb: (context) =>
    npm(["exec", "-w", "@alex/web", "--", "vite", "build"], context),
};

export type PluginOutcome = {
  plugin: string;
  /** `skipped`: not applied because another plugin failed to build. */
  outcome: "applied" | "removed" | "failed" | "skipped";
  /** Build errors as `file:line:column: message`, or a host's error. */
  errors?: string[];
};
export type ApplyResult =
  /** Nothing changed since this server started or last applied. */
  | { kind: "current"; startedAt: number; webSkipped?: true }
  /** A check failed; nothing was applied. `output` is the tail of the command's output. */
  | { kind: "refused"; check: "typecheck" | "web"; output: string }
  | {
      kind: "applied";
      web: boolean;
      /** The web build is outside this checkout (`ALEX_WEB_DIST`): web changes weren't looked for. */
      webSkipped?: true;
      plugins: PluginOutcome[];
      /** The server restarts once the answer is sent. */
      restarting: boolean;
    };
export type Updates = {
  /** The checkout this server runs from: the repository root. */
  readonly checkout: string;
  /** The web build pages should run, or `null` when none is built. */
  webBuild(): string | null;
  subscribe(listener: () => void): () => void;
  /** Applies every change. Calls run one at a time: a second call waits for the first, then applies what is left. */
  apply(context: Context): Promise<ApplyResult>;
};

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** The rollout's outcome per built plugin. */
function rolledOutcomes(
  built: Built,
  result: RolloutResult,
  kinds: Readonly<Record<string, string>>,
): PluginOutcome[] {
  const failures = new Map<string, string[]>();
  const fail = (plugin: string, text: string) =>
    failures.set(plugin, [...(failures.get(plugin) ?? []), text]);
  const changed = [...new Set(built.facets.map((facet) => facet.plugin))];
  for (const step of result.steps)
    for (const each of step.hosts) {
      if ("report" in each)
        for (const { plugin, error } of each.report.failed)
          fail(plugin, `${each.host}: ${errorText(error)}`);
      else if ("error" in each)
        for (const facet of built.facets)
          if (facet.facet === kinds[step.name])
            fail(facet.plugin, `${each.host}: ${errorText(each.error)}`);
    }
  if (result.stopped) {
    const { stopped } = result;
    const shipped = new Set(
      result.steps
        .filter((step) => step.name !== stopped.step)
        .map((step) => kinds[step.name]),
    );
    for (const facet of built.facets)
      if (!shipped.has(facet.facet))
        fail(facet.plugin, `${stopped.step}: ${errorText(stopped.error)}`);
  }
  return [
    ...changed.map((plugin): PluginOutcome => {
      const errors = failures.get(plugin);
      return errors
        ? { plugin, outcome: "failed", errors: [...new Set(errors)] }
        : { plugin, outcome: "applied" };
    }),
    ...built.removed.map(
      (plugin): PluginOutcome => ({ plugin, outcome: "removed" }),
    ),
  ];
}

export function createUpdates(options: {
  plugins: Plugins;
  host: Host<AlexPrincipal>;
  workers: ConversationWorkers;
  webDist: string;
  supervisor: Supervisor | undefined;
  /** Runs `npm run typecheck`, then `vite build`; tests pass fakes. */
  commands?: UpdateCommands;
}): Updates {
  const { plugins, host, workers, supervisor } = options;
  const commands = options.commands ?? npmCommands;
  const startedAt = Date.now();
  const listeners = new Set<() => void>();
  // Web changes are applied only to the checkout's own build.
  const ownWeb =
    resolve(options.webDist) === resolve(CHECKOUT, "apps/web/dist");
  let webBuild = readBuildRecord(options.webDist)?.id ?? null;
  let queue: Promise<unknown> = Promise.resolve();

  const publishWeb = () => {
    const id = readBuildRecord(options.webDist)?.id ?? null;
    if (id === webBuild) return;
    webBuild = id;
    for (const listener of [...listeners]) listener();
  };

  /** Rolls `built` out to the server and every running worker. */
  async function rollout(
    built: Built,
    context: Context,
  ): Promise<PluginOutcome[]> {
    const failed = built.facets.flatMap((facet) =>
      facet.kind === "failed" ? [facet] : [],
    );
    if (failed.length) {
      const errors = new Map<string, string[]>();
      for (const facet of failed)
        errors.set(facet.plugin, [
          ...(errors.get(facet.plugin) ?? []),
          ...facet.errors,
        ]);
      const skipped = [
        ...new Set(built.facets.map((facet) => facet.plugin)),
      ].filter((plugin) => !errors.has(plugin));
      return [
        ...[...errors].map(
          ([plugin, errors]): PluginOutcome => ({
            plugin,
            outcome: "failed",
            errors,
          }),
        ),
        ...skipped.map(
          (plugin): PluginOutcome => ({ plugin, outcome: "skipped" }),
        ),
      ];
    }
    const result = await plugins.rollout(
      [plugins.step("server", host), workers.workers.step("workers")],
      built,
      context,
    );
    return rolledOutcomes(built, result, {
      server: "server",
      workers: "worker",
    });
  }

  async function apply(context: Context): Promise<ApplyResult> {
    const marks = plugins.state.value;
    const names = [...new Set([...marks.dirty, ...marks.install])];
    // Building changes no running code. It discovers added and removed plugins when the set changed, and a set mark
    // can come from a change that leaves every plugin as it was.
    const built =
      names.length > 0 || marks.set
        ? await plugins.build(names, context)
        : undefined;
    const pluginsChanged =
      !!built && (built.facets.length > 0 || built.removed.length > 0);
    const web = ownWeb && (await webChanged(options.webDist));
    const webSkipped = ownWeb ? {} : { webSkipped: true as const };
    if (!marks.base && !pluginsChanged && !web)
      return { kind: "current", startedAt, ...webSkipped };
    const typecheck = await commands.typecheck(context);
    if (!typecheck.ok)
      return { kind: "refused", check: "typecheck", output: typecheck.output };
    if (web) {
      const built = await commands.buildWeb(context);
      if (!built.ok)
        return { kind: "refused", check: "web", output: built.output };
    }
    if (marks.base) {
      if (!supervisor)
        throw domainError(
          "restart_unavailable",
          "Restart Alex with npm start to apply base changes",
        );
      const resume = Object.entries(workers.workers.state.value)
        .filter(
          ([key, state]) =>
            key.startsWith(WORKER_PREFIX) &&
            (state.status === "starting" || state.status === "running"),
        )
        .map(([key]) => key.slice(WORKER_PREFIX.length));
      // The new server loads every plugin and the new web build from disk.
      setImmediate(() => supervisor.restart(resume));
      return {
        kind: "applied",
        web,
        ...webSkipped,
        plugins: [],
        restarting: true,
      };
    }
    const outcomes =
      built && pluginsChanged ? await rollout(built, context) : [];
    // A finished web build is served already, even when a plugin failed.
    if (web) publishWeb();
    return {
      kind: "applied",
      web,
      ...webSkipped,
      plugins: outcomes,
      restarting: false,
    };
  }

  return {
    checkout: CHECKOUT,
    webBuild: () => webBuild,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    apply(context) {
      const run = queue.then(() => apply(context));
      queue = run.catch(() => {});
      return run;
    },
  };
}
