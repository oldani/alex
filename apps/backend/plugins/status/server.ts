import {
  defineFacet,
  requireOwner,
  forbidden,
  grantBy,
  isOwner,
  notGranted,
} from "@alex/app/v1";
import { ConversationWorkers } from "@alex/app/v1/server";
import {
  StatusStore,
  ConversationStatus,
  type ConversationWorkerStatus,
} from "./contract.ts";
export default defineFacet((host) => {
  host.serve(StatusStore, (_, self) => {
    const registry = self.registry(ConversationWorkers);
    const workers = () => {
      const value = registry.value.get("default");
      if (!value) throw new Error("Workers unavailable");
      return value;
    };
    const reported = self.writable<
      Record<string, { generation: number; working: boolean; step?: string }>
    >({});
    const states = self.follow(async (observer, ctx) => {
      const watch = await workers().workers.state.watch(ctx);
      watch.start(async (call) => {
        if (call.kind === "value") observer.advance(call, ctx);
      });
      return { value: watch.value, detach: () => watch.stop().then(() => {}) };
    });
    return {
      statuses: self.derive([states, reported], ([states, reported]) => {
        const result: Record<string, ConversationWorkerStatus> = {};
        for (const [key, state] of Object.entries(states)) {
          const id = key.slice("conversation|".length),
            report = reported[id];
          result[id] = {
            running: state.status === "running",
            working:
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
      }),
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
