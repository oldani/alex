// Adapted from pi/apps/p2/src/hosts/session-workers.ts (MIT).
import {
  createWriteStream,
  mkdirSync,
  realpathSync,
  renameSync,
  statSync,
  type WriteStream,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Host, Store } from "@earendil-works/chord";
import type { Plugins } from "@earendil-works/chord/plugins";
import {
  createWorkers,
  type WorkersError,
} from "@earendil-works/chord/workers";
import {
  BACKGROUND_CONTEXT,
  type Context,
} from "@earendil-works/chord/context";
import {
  Conversation,
  type AlexPrincipal,
  type ChatMeta,
  type ConversationId,
} from "#src/app/v1/index.ts";
import type { WorkerInit } from "#src/app/v1/worker.ts";
const PREFIX = "conversation|";
/** The conversation of a worker address, `conversation|<id>`. */
const idOf = (address: string) =>
  address.slice(PREFIX.length) as ConversationId;
const LOG_LIMIT = 1024 * 1024;
const CRASH_RESTARTS = 5;
const CRASH_WINDOW_MS = 60_000;
/** One conversation's log: an append stream, rotated to `<path>.1` past `LOG_LIMIT` bytes. */
function logWriter(path: string) {
  let size = 0;
  try {
    size = statSync(path).size;
  } catch {
    /* A new log. */
  }
  let stream: WriteStream | undefined;
  return {
    write(chunk: Uint8Array) {
      if (size >= LOG_LIMIT) {
        stream?.end();
        stream = undefined;
        try {
          renameSync(path, `${path}.1`);
        } catch {
          /* Nothing to rotate. */
        }
        size = 0;
      }
      stream ??= createWriteStream(path, { flags: "a", mode: 0o600 });
      stream.write(chunk);
      size += chunk.byteLength;
    },
    end: () => stream?.end(),
  };
}
export type ConversationWorkers = ReturnType<typeof conversationWorkers>;
export function conversationWorkers(
  host: Host<AlexPrincipal>,
  plugins: Plugins,
  home: string,
  meta: (id: ConversationId, ctx: Context) => Promise<ChatMeta>,
  options: {
    /** The repository root this server runs from, told to every worker. */
    checkout: string;
    store: Store | undefined;
    idleMs?: number;
    /** Where worker failures go once handled; tests that cause them collect them. */
    onError?: (error: WorkersError) => void;
  },
) {
  const realHome = realpathSync(home);
  const logs = join(home, "logs");
  const generations = new Map<ConversationId, number>();
  const crashes = new Map<ConversationId, number[]>();
  const reasons = new Map<ConversationId, string>();
  const writers = new Map<ConversationId, ReturnType<typeof logWriter>>();
  const generation = (id: ConversationId) => generations.get(id) ?? 0;
  let closed = false;
  let running = new Set<string>();
  const writer = (id: ConversationId) => {
    let value = writers.get(id);
    if (!value) {
      mkdirSync(logs, { recursive: true, mode: 0o700 });
      value = logWriter(join(logs, `conversation-${id}.log`));
      writers.set(id, value);
    }
    return value;
  };
  const failed = (error: WorkersError) => {
    if (error.kind === "worker_failed") {
      const reason =
        error.error instanceof Error
          ? error.error.message
          : String(error.error);
      const tail = error.stderrTail?.trim().split("\n").slice(-6).join("\n");
      reasons.set(
        idOf(error.address),
        `${reason}${tail ? `: ${tail}` : ""}`.replaceAll(home, "<ALEX_HOME>"),
      );
    }
    if (error.kind === "worker_exited" && running.has(error.address)) {
      const id = idOf(error.address);
      const recent = (crashes.get(id) ?? []).filter(
        (at) => Date.now() - at < CRASH_WINDOW_MS,
      );
      if (recent.length < CRASH_RESTARTS) {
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
    (options.onError ?? ((error) => console.error("workers", error)))(error);
  };
  const workers = createWorkers(
    host,
    Conversation,
    {
      kind: "worker",
      store: options.store,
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
        const value = await meta(id, ctx);
        generations.set(id, generation(id) + 1);
        const init: WorkerInit = {
          home,
          conversation: id,
          generation: generation(id),
          meta: value,
          checkout: options.checkout,
        };
        return init;
      },
      lock: (address) => `alex:${realHome}:worker:${address.params.id}`,
      idleMs: () => options.idleMs ?? 300_000,
      plugins,
      onOutput: (address, _stream, chunk) =>
        writer(address.params.id).write(chunk),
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
      for (const key of running) reasons.delete(idOf(key));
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
    error: (id: ConversationId) => reasons.get(id),
    async retry(id: ConversationId, ctx: Context) {
      crashes.delete(id);
      await workers.retry(Conversation({ id }), ctx);
    },
    /** Stops a deleted conversation's worker and drops what this component kept for it. */
    async forget(id: ConversationId, ctx: Context) {
      await workers.stop(Conversation({ id }), ctx);
      crashes.delete(id);
      reasons.delete(id);
      writers.get(id)?.end();
      writers.delete(id);
    },
    async close(ctx: Context) {
      closed = true;
      await (await stateWatch).stop();
      await workers.close(ctx);
      for (const value of writers.values()) value.end();
    },
  };
}
