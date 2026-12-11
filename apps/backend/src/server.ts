import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { openStore, sqliteBackend, constant } from "@earendil-works/chord";
import { nodeCompression } from "@earendil-works/chord/compression";
import {
  privateDirectory,
  privateStore,
  filesFacet,
} from "@earendil-works/chord/app/files";
import {
  BACKGROUND_CONTEXT,
  withAbortSignal,
} from "@earendil-works/chord/context";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import { createHttp, Http, Authenticators } from "@earendil-works/chord/http";
import { processLock } from "@earendil-works/chord/workers";
import { arr, compile, str } from "@earendil-works/pi-schema";
import {
  ConversationWorker,
  createHost,
  defineFacet,
  Server,
  serveKeyed,
  type ConversationId,
} from "./app/v1/index.ts";
import { Catalog } from "#plugins/conversations/contract.ts";
import { conversationWorkers } from "./hosts/conversation-workers.ts";
import {
  ServerInfo,
  OwnerAccesses,
  ConversationWorkers,
  Updates,
  VOICE_IDLE_MS,
  VoiceSettings,
} from "./app/v1/server.ts";
import {
  CHECKOUT,
  createUpdates,
  type UpdateCommands,
} from "./hosts/updates.ts";
import { openPlugins, SERVER_PACKAGES } from "./hosts/plugins.ts";
import { reportReady, supervisor, type Supervisor } from "./hosts/restart.ts";
import { OwnerAccess, privateWrite } from "./auth/owner-access.ts";
import { authRoutes } from "./auth/routes.ts";
import { webRoutes } from "./web/routes.ts";
import { readConfig, localOrigin, type Config } from "./config.ts";

const ctx = BACKGROUND_CONTEXT;
/** Closes every resource in reverse order of opening, even when one fails. */
function closers() {
  const stack: (() => unknown)[] = [];
  let closing: Promise<void> | undefined;
  return {
    add<T>(value: T, close: (value: T) => unknown) {
      stack.push(() => close(value));
      return value;
    },
    close: () =>
      (closing ??= (async () => {
        const errors: unknown[] = [];
        for (const close of stack.reverse()) {
          try {
            await close();
          } catch (error) {
            errors.push(error);
          }
        }
        if (errors.length)
          throw new AggregateError(errors, "Server shutdown failed");
      })()),
  };
}
/** A fetch-only host in tests, a loopback listener in production. Always source-run, never an emitted backend bundle. */
export async function createServer(
  config: Config,
  options: {
    listen?: boolean;
    lock?: boolean;
    now?: () => number;
    plugins?: ReturnType<typeof openPlugins>;
    idleMs?: number;
    voiceIdleMs?: number;
    /** Fetch model catalogs from pi.dev (default). Tests turn it off to stay offline. */
    fetchModelCatalogs?: boolean;
    missingFolderPollMs?: number;
    /** Conversations whose workers ran before a restart: their workers start again, and Durable resumes their runs. */
    resume?: readonly ConversationId[];
    /** The supervisor that restarts this server; `undefined` when none runs it. */
    supervisor?: Supervisor | undefined;
    /** How applying changes typechecks and builds the web app, and the checkout it applies; tests pass fakes. */
    updates?: { commands?: UpdateCommands; checkout?: string };
    /** Where the host's and the workers' errors go (default: the console); tests that cause failures collect them. */
    onError?: (source: "host" | "workers", error: unknown) => void;
  } = {},
) {
  await privateDirectory(config.home);
  const report =
    options.onError ??
    ((source: string, error: unknown) => console.error(source, error));
  const resources = closers();
  try {
    if (options.lock !== false)
      resources.add(
        await processLock(
          `alex:server:${await realpath(config.home)}`,
          withAbortSignal(AbortSignal.timeout(1000), ctx),
        ),
        (lock) => lock.release(),
      );
    // Open in reverse shutdown order: HTTP, workers, host, store, plugins, owner access, lock.
    const access = resources.add(
      await OwnerAccess.open(config.home, options.now),
      (access) => access.close(),
    );
    const plugins = resources.add(options.plugins ?? openPlugins(), (plugins) =>
      plugins.close(),
    );
    const dir = join(config.home, "server");
    await privateDirectory(dir);
    const path = join(dir, "store.sqlite");
    await privateStore(path);
    const store = resources.add(
      await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), ctx),
      (store) => store.close(ctx),
    );
    const host = resources.add(
      createHost({
        address: Server(),
        principal: { kind: "server" },
        store,
        compression: nodeCompression,
        onError: (error) => report("host", error),
      }),
      (host) => host.close(ctx),
    );
    const checkout = options.updates?.checkout ?? CHECKOUT;
    const workers = resources.add(
      conversationWorkers(
        host,
        plugins,
        config.home,
        (id, context) =>
          host.root(
            async (c) => (await c.get(Catalog, {})).meta({ id }, c),
            context,
          ),
        {
          checkout,
          store,
          ...(options.idleMs === undefined ? {} : { idleMs: options.idleMs }),
          onError: (error) => report("workers", error),
        },
      ),
      (workers) => workers.close(ctx),
    );
    // Closed first: HTTP drains before the host is sealed.
    const http = resources.add(
      createHttp(
        host,
        {
          ...(options.listen === false
            ? {}
            : { listen: { host: config.host, port: config.port } }),
          links: { path: "/chord", options: { maxPayload: 4 * 1024 * 1024 } },
          onError: (error) => console.error("http", error),
        },
        ctx,
      ),
      (http) => http.close(ctx),
    );
    const updates = createUpdates({
      plugins,
      host,
      workers,
      webDist: config.webDist,
      supervisor: options.supervisor,
      ...options.updates,
      checkout,
    });
    const core = defineFacet((facets, self) => {
      serveKeyed(facets, OwnerAccesses);
      serveKeyed(facets, ConversationWorkers);
      self.contribute(ConversationWorkers, { default: workers });
      serveKeyed(facets, Updates);
      self.contribute(Updates, { default: updates });
      facets.serve(ServerInfo, () => ({
        home: constant(config.home),
        port: constant(config.port),
        publicUrl: constant(config.publicUrl ?? null),
        allowedHosts: constant(config.allowedHosts),
        fetchModelCatalogs: constant(options.fetchModelCatalogs ?? true),
        missingFolderPollMs: constant(options.missingFolderPollMs ?? 10_000),
      }));
      facets.serve(VoiceSettings, () => ({
        command: constant(config.voiceHelper ?? null),
        idleMs: constant(options.voiceIdleMs ?? VOICE_IDLE_MS),
      }));
      self.contribute(OwnerAccesses, {
        owner: {
          access,
          revoke: (revocation, context) => host.revoke(revocation, context),
        },
      });
      self.contribute(Authenticators, async (request) => {
        const session = access.session(request, config.port);
        if (!session) return undefined;
        void access.used(session.id);
        return { kind: "owner", device: session.id };
      });
      self.contribute(Http, {
        hosts: config.allowedHosts,
        csp: {
          // Highlights compiles its bundled lexer without enabling JavaScript eval.
          "script-src": ["'wasm-unsafe-eval'"],
          "style-src": ["'self'", "'unsafe-inline'"],
          "img-src": ["'self'", "data:", "blob:"],
          "font-src": ["'self'", "data:"],
          "worker-src": ["'self'"],
          "manifest-src": ["'self'"],
        },
        routes: {
          ...authRoutes(access, config.port, (device) =>
            host.revoke({ device }, ctx),
          ),
          ...webRoutes(config.webDist, access, config.port),
        },
      });
    });
    await plugins.load(
      host,
      {
        kind: "server",
        core: [
          { name: "chord.http", facet: http.facet },
          { name: "chord.app.files", facet: filesFacet(join(dir, "files")) },
          { name: "@alex/core", facet: core },
        ],
        modules: SERVER_PACKAGES,
      },
      ctx,
    );
    if (options.listen !== false) await http.listening(ctx);
    // A change to a file the worker base was built from restarts the server too.
    void workers.workers
      .build()
      .then((built) => {
        if (built.kind === "built") return plugins.watchBase(built.inputs);
      })
      .catch((error) => console.error("plugins", error));
    for (const conversation of options.resume ?? [])
      void host
        .get(ConversationWorker, { conversation }, ctx)
        .then((ref) => ref.release())
        .catch((error) =>
          console.error(`Can't resume conversation ${conversation}`, error),
        );
    return {
      host,
      http,
      store,
      plugins,
      workers,
      access,
      close: resources.close,
    };
  } catch (error) {
    await resources.close();
    throw error;
  }
}
const resumeList = compile(arr(str()));
async function main() {
  const config = readConfig(process.env);
  const resume: unknown = JSON.parse(process.env.ALEX_RESUME ?? "[]");
  if (!resumeList.check(resume)) throw new Error("Invalid ALEX_RESUME");
  const server = await createServer(config, {
    // Checked above; the supervisor passes back the IDs the server gave it.
    resume: resume as ConversationId[],
    supervisor: supervisor(),
  });
  try {
    let closing = false;
    const shutdown = () => {
      if (closing) return;
      closing = true;
      void server
        .close()
        .catch((error) => {
          console.error(error);
          process.exitCode = 1;
        })
        // The supervisor's IPC channel would keep this process alive.
        .finally(() => process.connected && process.disconnect?.());
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
    reportReady();
    // A restart keeps the owner's sessions; a new token each time would only clutter the terminal.
    if (process.env.ALEX_RESTARTED === "1") return;
    const { token } = server.access.issueToken();
    await privateWrite(join(config.home, "owner-token.txt"), `${token}\n`);
    process.stdout.write(`Alex: open ${localOrigin(config)}/owner#${token}\n`);
    if (config.publicUrl)
      process.stdout.write(`Alex: open ${config.publicUrl}/owner#${token}\n`);
  } catch (error) {
    await server.close();
    throw error;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  void main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
    if (process.connected) process.disconnect?.();
  });
