// Applies a tested change to the running Alex: a staged web build, a plugin rollout, or a server restart. Base code, so
// that reloading a plugin can't replace the code that runs the rollout. Outcomes adapted from
// pi/apps/p2/src/hosts/server.ts (MIT).
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  utimes,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Host } from "@earendil-works/chord";
import type { Context } from "@earendil-works/chord/context";
import type {
  Built,
  Plugins,
  RolloutResult,
} from "@earendil-works/chord/plugins";
import { signalOf, type AlexPrincipal } from "#src/app/v1/index.ts";
import type {
  ApplyResult,
  PluginOutcome,
} from "#plugins/developer/contract.ts";
import type { ConversationWorkers } from "./conversation-workers.ts";
import type { Supervisor } from "./restart.ts";

export type { ApplyResult, PluginOutcome };

/** The repository root this server runs from. */
export const CHECKOUT = fileURLToPath(new URL("../../../../", import.meta.url));
const COMMAND_TIMEOUT_MS = 10 * 60_000;
const OUTPUT_TAIL = 8 * 1024;
const WORKER_PREFIX = "conversation|";
/** How long a hashed asset that no build wrote stays served, for tabs that stay open. */
const ASSET_GRACE_MS = 7 * 24 * 60 * 60_000;
/** What the web build reads, relative to the checkout: a change, addition, or deletion under one rebuilds it. */
const WEB_INPUTS = [
  "package.json",
  "package-lock.json",
  "apps/web/src",
  "apps/web/public",
  "apps/web/index.html",
  "apps/web/vite.config.ts",
  "apps/web/package.json",
  "apps/web/tsconfig.json",
  "apps/backend/src/app/v1",
  "apps/backend/src/hosts/identities.ts",
  "apps/backend/plugins",
];

/** Every file under `path`, a file or a directory; none when it is missing. */
async function filesUnder(path: string): Promise<string[]> {
  try {
    if (!(await stat(path)).isDirectory()) return [path];
    const entries = await readdir(path, {
      recursive: true,
      withFileTypes: true,
    });
    return entries
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name));
  } catch {
    return [];
  }
}

/** One hash of the web build's inputs in `checkout`: their paths and bytes. Only contracts count under plugins. */
async function webFingerprint(checkout: string) {
  const hash = createHash("sha256");
  for (const input of WEB_INPUTS) {
    const files = (await filesUnder(join(checkout, input)))
      .filter(
        (file) =>
          !file.split(sep).includes("node_modules") &&
          (input !== "apps/backend/plugins" ||
            file.endsWith(`${sep}contract.ts`)),
      )
      .sort();
    for (const file of files) {
      const bytes = await readFile(file).catch(() => undefined);
      hash.update(`${relative(checkout, file)}\0${bytes?.length ?? -1}\0`);
      if (bytes) hash.update(bytes);
    }
  }
  return hash.digest("hex");
}

/** Replaces `target` with a copy of `source` in one rename, so a request never reads a partial file. */
async function replaceFile(source: string, target: string) {
  await mkdir(dirname(target), { recursive: true });
  const temporary = join(dirname(target), `.alex-${process.pid}-tmp`);
  await copyFile(source, temporary);
  await rename(temporary, target);
}

/**
 * Switches the served web app in `dist` to the build in `staging`. Hashed assets come first, so every file the new
 * `index.html` names exists before it is served; `index.html` comes last. Assets the build didn't write stay for
 * `ASSET_GRACE_MS`, so open tabs can still load their lazy chunks.
 */
async function publishWeb(staging: string, dist: string) {
  const now = new Date();
  const files = (await filesUnder(staging)).map((file) =>
    relative(staging, file),
  );
  const assets = files.filter((file) => file.startsWith(`assets${sep}`));
  for (const file of assets) {
    const target = join(dist, file);
    // Hashed names: an existing file has the same bytes. Touching it restarts its grace period.
    if (await stat(target).catch(() => undefined))
      await utimes(target, now, now);
    else await replaceFile(join(staging, file), target);
  }
  for (const file of files)
    if (!assets.includes(file) && file !== "index.html")
      await replaceFile(join(staging, file), join(dist, file));
  await replaceFile(join(staging, "index.html"), join(dist, "index.html"));
  const written = new Set(assets);
  for (const file of await filesUnder(join(dist, "assets"))) {
    const name = relative(dist, file);
    if (written.has(name)) continue;
    const { mtimeMs } = await stat(file);
    if (now.getTime() - mtimeMs > ASSET_GRACE_MS)
      await rm(file, { force: true });
  }
}

/**
 * The served web build: the entry script that `dist/index.html` loads, such as `/assets/index-Ab12.js`. Its name has
 * the build's hash; `null` without a build.
 */
export async function servedEntry(dist: string): Promise<string | null> {
  const html = await readFile(join(dist, "index.html"), "utf8").catch(() => "");
  for (const [tag] of html.matchAll(/<script\b[^>]*>/g))
    if (/\btype="module"/.test(tag))
      return /\bsrc="([^"]+)"/.exec(tag)?.[1] ?? null;
  return null;
}

export type CommandResult = { ok: boolean; output: string };
export type UpdateCommands = {
  typecheck(context: Context): Promise<CommandResult>;
  /** Builds the web app into `outDir`, which nothing serves. */
  buildWeb(outDir: string, context: Context): Promise<CommandResult>;
};

/** Runs `npm args` in `cwd`; the last 8 KiB of its combined output. */
function npm(cwd: string, args: readonly string[], context: Context) {
  return new Promise<CommandResult>((done) => {
    let output = "";
    const keep = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-OUTPUT_TAIL);
    };
    const child = spawn("npm", args, {
      cwd,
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

const npmCommands = (checkout: string): UpdateCommands => ({
  typecheck: (context) => npm(checkout, ["run", "typecheck"], context),
  buildWeb: (outDir, context) =>
    npm(
      checkout,
      [
        "exec",
        "-w",
        "@alex/web",
        "--",
        "vite",
        "build",
        "--outDir",
        outDir,
        "--emptyOutDir",
      ],
      context,
    ),
});

export type Updates = {
  /** The web build pages should run (`servedEntry`); open pages reload when it changes. */
  webBuild(): string | null;
  subscribe(listener: () => void): () => void;
  /** Applies every change. Calls run one at a time: a second call waits for the first, then applies what is left. */
  apply(context: Context): Promise<ApplyResult>;
};

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** The rollout's outcome per built or removed plugin. */
function rolledOutcomes(
  built: Built,
  result: RolloutResult,
  kinds: Readonly<Record<string, string>>,
): PluginOutcome[] {
  const failures = new Map<string, string[]>();
  const fail = (plugin: string, text: string) =>
    failures.set(plugin, [...(failures.get(plugin) ?? []), text]);
  for (const step of result.steps)
    for (const each of step.hosts) {
      if (each.kind === "reloaded")
        for (const { plugin, error } of each.report.failed)
          fail(plugin, `${each.host}: ${errorText(error)}`);
      else if (each.kind === "failed")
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
    ...[...new Set(built.facets.map((facet) => facet.plugin))].map(
      (plugin): PluginOutcome => {
        const errors = failures.get(plugin);
        return errors
          ? { plugin, outcome: "failed", errors: [...new Set(errors)] }
          : { plugin, outcome: "applied" };
      },
    ),
    ...built.removed.map((plugin): PluginOutcome => ({
      plugin,
      outcome: "removed",
    })),
  ];
}

export function createUpdates(options: {
  plugins: Plugins;
  host: Host<AlexPrincipal>;
  workers: ConversationWorkers;
  webDist: string;
  supervisor: Supervisor | undefined;
  /** Runs `npm run typecheck` and `vite build`; tests pass fakes. */
  commands?: UpdateCommands;
  /** The repository root: `CHECKOUT`, or another folder in tests. */
  checkout: string;
}): Updates {
  const { plugins, host, workers, supervisor, checkout, webDist } = options;
  const commands = options.commands ?? npmCommands(checkout);
  const startedAt = Date.now();
  // The served web app was built from the checkout as it is now: `npm run build`, then `npm start`.
  let servedWeb = webFingerprint(checkout);
  /** The plugins the hosts run: the loaded set until a rollout changes it. Read at the first apply, after load. */
  let running: Set<string> | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  let webBuild: string | null = null;
  const listeners = new Set<() => void>();
  const readWebBuild = async () => {
    const entry = await servedEntry(webDist);
    if (entry === webBuild) return;
    webBuild = entry;
    for (const listener of [...listeners]) listener();
  };
  void readWebBuild();
  const discovered = () =>
    new Set(plugins.discovery.plugins.map((plugin) => plugin.name));

  /**
   * Builds what differs between the files and the running plugins. It changes nothing that runs. Additions and
   * removals count against the running set, so a refused apply leaves them to the next one.
   */
  async function buildPlugins(context: Context) {
    running ??= discovered();
    const marks = plugins.state.value;
    const before = discovered();
    const added = [...before].filter((name) => !running?.has(name));
    const names = [...new Set([...marks.dirty, ...marks.install, ...added])];
    const removedBefore = [...running].some((name) => !before.has(name));
    if (!names.length && !marks.set && !removedBefore) return undefined;
    const built = await plugins.build(names, context);
    const now = discovered();
    const removed = [...running].filter((name) => !now.has(name));
    // The same object: a rollout clears the dirty marks of the build it was given.
    return Object.assign(built, {
      removed: [...new Set([...built.removed, ...removed])],
    });
  }

  /** Rolls `built` out to the server, then to every running worker. */
  async function rollout(built: Built, context: Context) {
    const result = await plugins.rollout(
      [plugins.step("server", host), workers.workers.step("workers")],
      built,
      context,
    );
    const outcomes = rolledOutcomes(built, result, {
      server: "server",
      workers: "worker",
    });
    running = discovered();
    return outcomes;
  }

  async function apply(context: Context): Promise<ApplyResult> {
    // Sweeps first, so a save whose watcher event has not arrived still counts.
    const base = await plugins.changedBase(context);
    const built = await buildPlugins(context);
    const pluginsChanged =
      !!built && (built.facets.length > 0 || built.removed.length > 0);
    const fingerprint = await webFingerprint(checkout);
    const web = fingerprint !== (await servedWeb);
    if (base.length === 0 && !pluginsChanged && !web)
      return { kind: "current", startedAt };

    // Refuse what can't be applied before running anything slow, and before anything that runs changes.
    if (base.length > 0 && !supervisor)
      return { kind: "refused", check: "supervisor" };
    const failed = (built?.facets ?? []).flatMap((facet) =>
      facet.kind === "failed" ? [facet] : [],
    );
    if (failed.length) {
      const errors = new Map<string, string[]>();
      for (const facet of failed)
        errors.set(facet.plugin, [
          ...(errors.get(facet.plugin) ?? []),
          ...facet.errors,
        ]);
      return {
        kind: "refused",
        check: "plugins",
        plugins: [...errors].map(([plugin, errors]) => ({
          plugin,
          outcome: "failed",
          errors,
        })),
      };
    }
    const typecheck = await commands.typecheck(context);
    if (!typecheck.ok)
      return { kind: "refused", check: "typecheck", output: typecheck.output };
    if (web) {
      const staging = await mkdtemp(join(tmpdir(), "alex-web-"));
      try {
        const result = await commands.buildWeb(staging, context);
        if (!result.ok)
          return { kind: "refused", check: "web", output: result.output };
        if (!(await stat(join(staging, "index.html")).catch(() => undefined)))
          return {
            kind: "refused",
            check: "web",
            output: `${result.output}\nThe build wrote no index.html.`.trim(),
          };
        // From here on, the change is live.
        await publishWeb(staging, webDist);
        servedWeb = Promise.resolve(fingerprint);
        await readWebBuild();
      } finally {
        await rm(staging, { recursive: true, force: true });
      }
    }
    if (base.length > 0) {
      const resume = Object.entries(workers.workers.state.value)
        .filter(
          ([key, state]) =>
            key.startsWith(WORKER_PREFIX) &&
            (state.status === "starting" || state.status === "running"),
        )
        .map(([key]) => key.slice(WORKER_PREFIX.length));
      // After the answer is sent. The new server loads every plugin from disk.
      setImmediate(() => supervisor?.restart(resume));
      return { kind: "applied", web, plugins: [], restartRequested: true };
    }
    return {
      kind: "applied",
      web,
      plugins: built && pluginsChanged ? await rollout(built, context) : [],
      restartRequested: false,
    };
  }

  return {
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
