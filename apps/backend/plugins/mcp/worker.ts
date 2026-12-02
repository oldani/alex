// Adapted from pi/apps/p2/plugins/mcp/worker.ts (MIT).
// The MCP plugin's worker facet: the worker object holding the server's `Mcp` view. It leases the conversation's
// folder once live and again whenever the view (re)activates, and offers the lease's servers as one extension per
// server that follows the view's `servers`. No MCP process or credential is ever in a worker.
import type { Extension } from "@earendil-works/pi-durable";
import {
  defineFacet,
  expectVariant,
  inVariant,
  local,
  signalOf,
  until,
} from "@alex/app/v1";
import { withAbortSignal } from "@alex/app/v1/node";
import { Extensions, InputGates, workerOf } from "@alex/app/v1/worker";
import { Mcp, type Instance } from "./contract.ts";
import { FIRST_LIST_WAIT_MS } from "./timing.ts";
import { mcpExtensions, type McpCall } from "./tools.ts";

const McpWorker = local("alex.mcp-worker", {
  version: 1,
  params: {},
  members: {},
});

/** How long a failed lease waits before it tries again. */
const RETRY_MS = 1000;

export default defineFacet((host) =>
  host.serve(McpWorker, (_, self) => {
    const worker = workerOf(self);
    const view = self.get(Mcp, {});
    const call: McpCall = (request, context) =>
      worker().root(
        (ctx) => expectVariant(view, "worker").call(request, ctx),
        context,
      );
    const extensions = self.writable<Readonly<Record<string, Extension>>>({});
    self.contribute(Extensions, extensions);
    // Counts re-activations of the view (a new view object after a server restart, a reload).
    const activated = self.writable(0);
    let previous: string | undefined;
    self.on(view.state, async ({ value }) => {
      if (
        value.kind === "live" &&
        previous !== undefined &&
        previous !== "live"
      )
        activated.set(activated.value + 1);
      previous = value.kind;
    });
    const activations = self.derive([activated], ([count]) => count);
    // Whether this object leased once: a first message waits for it.
    const leasedOnce = self.writable(false);
    const leased = self.derive([leasedOnce], ([value]) => value);
    self.onLive(async (ctx) => {
      while (!signalOf(ctx).aborted) {
        const seen = activated.value;
        try {
          await expectVariant(view, "worker").lease(
            { cwd: worker().init.meta.cwd },
            ctx,
          );
        } catch (error) {
          if (signalOf(ctx).aborted) return;
          if (
            error instanceof Error &&
            "code" in error &&
            error.code === "forbidden"
          ) {
            console.error(
              "mcp: a newer worker of this conversation leases its MCP servers",
              error,
            );
            return;
          }
          console.error(
            "mcp: leasing this conversation's MCP servers failed, retrying:",
            error,
          );
          await new Promise((resolve) => setTimeout(resolve, RETRY_MS).unref());
          continue;
        }
        leasedOnce.set(true);
        if (activated.value !== seen) continue;
        await until(activations, (count) => count !== seen, ctx).catch(
          () => {},
        );
      }
    });
    // The lease's servers as extensions: a new instance, tool list, summary or instructions makes new ones.
    self.onLive(async (ctx) => {
      const servers = await expectVariant(view, "worker").servers.watch(ctx);
      try {
        let offered = "";
        const offer = (instances: readonly Instance[]) => {
          const shown = instances.map(
            ({ id, server, oauth, tools, instructions, description }) => ({
              id,
              server,
              oauth,
              tools,
              ...(instructions === undefined ? {} : { instructions }),
              ...(description === undefined ? {} : { description }),
            }),
          );
          const key = JSON.stringify(shown);
          if (key === offered) return;
          offered = key;
          extensions.set(mcpExtensions(shown, call));
        };
        offer(servers.value);
        servers.start(async (change) => {
          if (change.kind === "value") offer(change.value);
        });
        await new Promise<void>((resolve) => {
          const signal = signalOf(ctx);
          if (signal.aborted) resolve();
          else
            signal.addEventListener("abort", () => resolve(), { once: true });
        });
      } finally {
        await servers.stop();
      }
    });
    // A message waits a little for servers still listing their tools for the first time, so its turn has them.
    self.contribute(InputGates, {
      "alex.mcp": async (ctx) => {
        const listing = (instances: readonly Instance[]) =>
          instances.some(
            (i) => i.status === "starting" && i.tools.length === 0,
          );
        // Without the server's view, the message goes ahead: MCP never blocks a conversation.
        const members = inVariant(view, "worker");
        if (!members) return;
        const waiting = withAbortSignal(
          AbortSignal.any([
            signalOf(ctx),
            AbortSignal.timeout(FIRST_LIST_WAIT_MS),
          ]),
          ctx,
        );
        try {
          await until(leased, (value) => value, waiting);
          await until(
            members.servers,
            (instances) => !listing(instances),
            waiting,
          );
        } catch {
          // Waited long enough: the turn starts with the tools listed so far.
        }
      },
    });
    return {};
  }),
);
