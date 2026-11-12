// Adapted from pi/apps/p2/src/hosts/session-workers.ts (MIT).
import {
  appendFileSync,
  mkdirSync,
  renameSync,
  statSync,
  realpathSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Host } from "@earendil-works/chord";
import type { Plugins } from "@earendil-works/chord/plugins";
import {
  createWorkers,
  type WorkersError,
} from "@earendil-works/chord/workers";
import {
  BACKGROUND_CONTEXT,
  type Context,
} from "@earendil-works/chord/context";
import { Conversation, type AlexPrincipal } from "../app/v1/index.ts";
import type { WorkerInit } from "../app/v1/worker.ts";
export type ConversationWorkers = ReturnType<typeof conversationWorkers>;
export function conversationWorkers(
  host: Host<AlexPrincipal>,
  plugins: Plugins,
  home: string,
  values: (
    id: string,
    ctx: Context,
  ) => Promise<Omit<WorkerInit, "generation" | "home" | "conversation">>,
  options: { idleMs?: number } = {},
) {
  const realHome = realpathSync(home);
  const generations = new Map<string, number>();
  const crashes = new Map<string, number[]>();
  const reasons = new Map<string, string>();
  const generation = (id: string) => generations.get(id) ?? 0;
  let closed = false;
  let running = new Set<string>();
  const failed = (error: WorkersError) => {
    if (error.kind === "worker_failed") {
      const reason =
        error.error instanceof Error
          ? error.error.message
          : String(error.error);
      const tail = error.stderrTail?.trim().split("\n").slice(-6).join("\n");
      reasons.set(
        error.address.slice("conversation|".length),
        `${reason}${tail ? `: ${tail}` : ""}`.replaceAll(home, "<ALEX_HOME>"),
      );
    }
    if (error.kind === "worker_exited" && running.has(error.address)) {
      const id = error.address.slice("conversation|".length);
      const recent = (crashes.get(id) ?? []).filter(
        (at) => Date.now() - at < 60_000,
      );
      if (recent.length < 5) {
        crashes.set(id, [...recent, Date.now()]);
        setImmediate(() => {
          if (!closed)
            void workers
              .stop(Conversation({ id }), BACKGROUND_CONTEXT)
              .then(() =>
                workers.retry(Conversation({ id }), BACKGROUND_CONTEXT),
              )
              .catch(console.error);
        });
      }
    }
    console.error("workers", error);
  };
  const workers = createWorkers(
    host,
    Conversation,
    {
      kind: "worker",
      entry: fileURLToPath(new URL("../worker.ts", import.meta.url)),
      // The base is JavaScript; don't inherit tsx's test runner or watch arguments.
      execArgv: process.execArgv.filter(
        (arg) =>
          arg.startsWith("--conditions=") ||
          arg === "--experimental-strip-types",
      ),
      baseDir: join(home, "cache/workers/conversation"),
      compileCache: join(home, "cache/node"),
      authorize: (p) => p.kind === "owner" || p.kind === "server",
      principal: (address): AlexPrincipal => ({
        kind: "worker",
        conversation: address.params.id,
        generation: generation(address.params.id),
      }),
      start: async (address, ctx) => {
        const id = address.params.id;
        const init = await values(id, ctx);
        generations.set(id, generation(id) + 1);
        return { ...init, home, conversation: id, generation: generation(id) };
      },
      lock: (address) => `alex:${realHome}:worker:${address.params.id}`,
      idleMs: () => options.idleMs ?? 300_000,
      plugins,
      onOutput: (address, _stream, chunk) => {
        const dir = join(home, "logs");
        mkdirSync(dir, { recursive: true, mode: 0o700 });
        const path = join(dir, `conversation-${address.params.id}.log`);
        try {
          if (statSync(path).size >= 1024 * 1024) renameSync(path, `${path}.1`);
        } catch (error) {
          if (
            !(
              error instanceof Error &&
              "code" in error &&
              error.code === "ENOENT"
            )
          )
            throw error;
        }
        appendFileSync(path, chunk, { mode: 0o600 });
      },
      onError: failed,
    },
    BACKGROUND_CONTEXT,
  );
  const stateWatch = workers.state.watch(BACKGROUND_CONTEXT).then((watch) => {
    const update = (states: typeof watch.value) => {
      running = new Set(
        Object.entries(states)
          .filter(([, state]) => state.status === "running")
          .map(([key]) => key),
      );
    };
    update(watch.value);
    watch.start(async (call) => {
      if (call.kind === "value") update(call.value);
    });
    return watch;
  });
  return {
    workers,
    generation,
    error: (id: string) => reasons.get(id),
    async retry(id: string, ctx: Context) {
      crashes.delete(id);
      await workers.retry(Conversation({ id }), ctx);
    },
    async close(ctx: Context) {
      closed = true;
      await (await stateWatch).stop();
      await workers.close(ctx);
    },
  };
}
