import { defineFacet, requireOwner, forbidden } from "@alex/app/v1";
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
      report: async (input, ctx) => {
        if (ctx.principal?.kind !== "server")
          throw forbidden("Server data object only");
        if (workers().generation(input.conversation) !== input.generation)
          return null;
        reported.set({
          ...reported.value,
          [input.conversation]: {
            generation: input.generation,
            working: input.working,
            ...(input.step ? { step: input.step } : {}),
          },
        });
        return null;
      },
    };
  });
  host.serve(ConversationStatus, (_, principal, self) => {
    const data = self.get(StatusStore, {});
    if (principal.kind === "worker")
      return {
        variant: "worker",
        members: {
          report: async (input, ctx) => {
            if (
              ctx.principal?.kind !== "worker" ||
              ctx.principal.conversation !== input.conversation ||
              ctx.principal.generation !== input.generation
            )
              throw forbidden("Worker report required");
            return data.report(input, ctx);
          },
        },
      };
    requireOwner(principal);
    return { variant: "owner", members: { statuses: data.statuses } };
  });
});
