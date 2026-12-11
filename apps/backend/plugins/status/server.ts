import {
  defineFacet,
  requireOwner,
  forbidden,
  grantBy,
  isOwner,
  notGranted,
  type ConversationId,
} from "@alex/app/v1";
import { workersOf } from "@alex/app/v1/server";
import {
  StatusStore,
  ConversationStatus,
  type ConversationWorkerStatus,
} from "./contract.ts";
export default defineFacet((host) => {
  host.serve(StatusStore, (_, self) => {
    const workers = workersOf(self);
    const reported = self.writable<
      Record<string, { generation: number; working: boolean; step?: string }>
    >({});
    /** Conversations whose create is running, with how many creates mark each. */
    const starting = self.writable<Record<string, number>>({});
    const states = self.follow(async (observer, ctx) => {
      const watch = await workers().workers.state.watch(ctx);
      watch.start(async (call) => {
        if (call.kind === "value") observer.advance(call, ctx);
      });
      return { value: watch.value, detach: () => watch.stop().then(() => {}) };
    });
    return {
      statuses: self.derive(
        [states, reported, starting],
        ([states, reported, starting]) => {
          const result: Record<string, ConversationWorkerStatus> = {};
          // A create in progress is working before its worker runs or reports.
          for (const id of Object.keys(starting))
            result[id] = { running: false, working: true };
          for (const [key, state] of Object.entries(states)) {
            // A worker address: `conversation|<id>`.
            const id = key.slice("conversation|".length) as ConversationId,
              report = reported[id];
            result[id] = {
              running: state.status === "running",
              working:
                id in starting ||
                (state.status === "running" &&
                  report?.generation === workers().generation(id) &&
                  report.working) ||
                false,
              ...(state.status === "failed"
                ? { error: workers().error(id) ?? state.error.message }
                : { pid: state.pid }),
              ...(report?.step ? { step: report.step } : {}),
            };
          }
          return result;
        },
      ),
      starting: async ({ conversation, starting: on }, ctx) => {
        if (ctx.principal?.kind !== "server")
          throw forbidden("Server data object only");
        const { [conversation]: count = 0, ...rest } = starting.value;
        const next = count + (on ? 1 : -1);
        starting.set(next > 0 ? { ...rest, [conversation]: next } : rest);
        return null;
      },
      report: async ({ conversation, generation, working, step }, ctx) => {
        if (ctx.principal?.kind !== "server")
          throw forbidden("Server data object only");
        if (workers().generation(conversation) !== generation) return null;
        reported.set({
          ...reported.value,
          [conversation]: { generation, working, ...(step ? { step } : {}) },
        });
        return null;
      },
    };
  });
  host.serve(
    ConversationStatus,
    (_, principal, _admitted, self) => {
      const data = self.get(StatusStore, {});
      if (principal.kind === "worker")
        return {
          statuses: notGranted,
          report: (work, ctx) => {
            const caller = ctx.principal;
            if (caller?.kind !== "worker") throw forbidden("Worker required");
            return data.report(
              {
                conversation: caller.conversation,
                generation: caller.generation,
                ...work,
              },
              ctx,
            );
          },
        };
      requireOwner(principal);
      return { statuses: () => data.statuses, report: notGranted };
    },
    {
      admit: grantBy((p) =>
        isOwner(p) ? ["owner"] : p.kind === "worker" ? ["worker"] : [],
      ),
    },
  );
});
