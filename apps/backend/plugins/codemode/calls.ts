// Adapted from pi/apps/p2/plugins/codemode/calls.ts (MIT).
import {
  LiveDoc,
  type Harness,
  type LiveState,
  type TaskId,
  type ToolExecutionApi,
} from "@earendil-works/pi-durable";
import type { Context } from "@earendil-works/chord/context";
/** What a call removed mid-script reports, as its output, before Durable settles it aborted. */
export const REMOVED_MESSAGE = "Code mode was removed while this script ran.";
/** How long to wait for that output to be committed to the call's slot before aborting anyway. */
const REPORT_MS = 2000;
/**
 * The codemode calls running in this worker. Removing the plugin closes the sandbox while the harness stays open, and
 * Durable stores no outcome for a script the sandbox ended, so nothing would settle it. On removal (not on a worker
 * stop, after which the next worker replays) each running call reports why, then is aborted through Durable.
 */
export class RunningCalls {
  readonly #calls = new Map<TaskId, ToolExecutionApi>();
  readonly #idle = new Set<() => void>();
  async track<T>(api: ToolExecutionApi, run: () => Promise<T>): Promise<T> {
    this.#calls.set(api.taskId, api);
    try {
      return await run();
    } finally {
      this.#calls.delete(api.taskId);
      if (this.#calls.size === 0) for (const resolve of this.#idle) resolve();
    }
  }
  /** Resolves once no call runs. */
  idle(): Promise<void> {
    if (this.#calls.size === 0) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        this.#idle.delete(done);
        resolve();
      };
      this.#idle.add(done);
    });
  }
  /** Ends every running call with an error result; resolves once each is terminal. */
  async cancel(harness: Harness, context: Context): Promise<void> {
    await Promise.all(
      [...this.#calls.values()].map(async (api) => {
        try {
          api.output(`${REMOVED_MESSAGE}\n`);
          await reported(harness, api, context);
        } catch {
          // Already settling: the abort below decides.
        }
        await harness.abortTask(api.taskId, context);
        await harness.waitForTask(api.taskId, context);
      }),
    );
  }
}
/** Resolves once the call's slot shows the removal message (output commits are throttled), or after a bound. */
async function reported(
  harness: Harness,
  api: ToolExecutionApi,
  context: Context,
): Promise<void> {
  const done = (live: Readonly<LiveState> | undefined) => {
    const slot = live?.tools?.find((tool) => tool.taskId === api.taskId);
    return (
      !slot ||
      slot.status === "done" ||
      slot.output?.includes(REMOVED_MESSAGE) === true
    );
  };
  let resolve: () => void = () => {};
  const shown = new Promise<void>((r) => {
    resolve = r;
  });
  const observation = await harness.observeDoc(
    LiveDoc,
    api.conversationId,
    {
      advance: (call) => {
        if (call.kind === "value" && done(call.value)) resolve();
      },
      end: () => resolve(),
    },
    context,
  );
  if (observation === undefined) return;
  const timer = setTimeout(resolve, REPORT_MS);
  try {
    if (!done(observation.value)) await shown;
  } finally {
    clearTimeout(timer);
    observation.detach();
  }
}
