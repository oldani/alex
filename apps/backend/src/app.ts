import Fastify from "fastify";
import { createEnvironments } from "./env/environments.js";
import { directoryRoutes } from "./routes/directories.js";
import { projectRoutes } from "./routes/projects.js";
import { createProjects, type Projects } from "./projects/store.js";
import { createGit } from "./projects/git.js";
import websocket from "@fastify/websocket";
import type { AuthContext } from "@earendil-works/pi-ai";
import type { Provider } from "@earendil-works/pi-ai/models";
import { isLoopback, prepareHome, type Config } from "./config.js";
import { openAlexDb } from "./db/alex-db.js";
import { settingsRoutes } from "./routes/settings.js";
import { userSettings, createSettingsStore } from "./settings/settings.js";
import { createMetaStore } from "./settings/meta.js";
import {
  openAgent,
  agentSettings,
  scratchPaths,
  type Agent,
} from "./agent/index.js";
import { createScratchStore, type ScratchStore } from "./projects/scratch.js";
import { originGuard } from "./http/origin-guard.js";
import { toApiError } from "./http/errors.js";
import { serveWeb } from "./http/static.js";
import { healthRoutes } from "./routes/health.js";
import { conversationRoutes } from "./routes/conversations.js";
import {
  createConversationService,
  type ConversationService,
} from "./agent/index.js";
import { socketHub, terminateSockets } from "./socket/hub.js";
import { createLogins, type Logins } from "./providers/logins.js";
import { loginRoutes } from "./routes/logins.js";
import { providerRoutes } from "./routes/providers.js";
import { resourceRoutes } from "./routes/resources.js";
import {
  createResourceLoader,
  type ResourceLoader,
} from "./resources/loader.js";
import { createFileSearch, type FileSearch } from "./resources/files.js";
import {
  createProviderService,
  type ProviderService,
} from "./providers/service.js";

const MAX_SOCKET_PAYLOAD_BYTES = 64 * 1024;
const SECRET_FIELDS = [
  "key",
  "apiKey",
  "token",
  "access",
  "refresh",
  "authorization",
];
// Pino wildcards match one level each, so cover top-level, one, and two levels deep.
const REDACT = SECRET_FIELDS.flatMap((name) => [
  name,
  `*.${name}`,
  `*.*.${name}`,
]);

export async function createApp(
  options: Config & {
    /** Replaces the built-in provider list (tests use faux providers). */
    providers?: readonly Provider[];
    authContext?: AuthContext;
    /** `false` disables logging; a stream captures it. Redaction always applies. */
    logger?: false | { stream: NodeJS.WritableStream };
  },
) {
  const app = Fastify({
    logger:
      options.logger === false ? false : { ...options.logger, redact: REDACT },
  });
  try {
    await prepareHome(options.home, (message) => app.log.warn(message));
    if (!isLoopback(options.host))
      app.log.warn(
        "Alex is reachable from your network without a login; prefer tailscale serve",
      );
    const db = await openAlexDb(options.home);
    app.addHook("onClose", async () => db.close());
    const settings = await createSettingsStore(db, userSettings, (message) =>
      app.log.warn(message),
    );
    const meta = createMetaStore(db);
    const providers = createProviderService({
      db,
      log: app.log,
      ...(options.providers ? { providers: options.providers } : {}),
      ...(options.authContext ? { authContext: options.authContext } : {}),
    });
    app.decorate("providers", providers);
    const logins = createLogins(providers, meta);
    app.decorate("logins", logins);
    app.addHook("onClose", async () => logins.close());
    const environments = createEnvironments((message) => app.log.warn(message));
    app.addHook("onClose", async () => environments.close());
    const projects = createProjects(
      db,
      createGit(environments.hostEnv),
      (err) => app.log.warn({ err }, "Unable to publish projects"),
    );
    app.decorate("projects", projects);
    app.addHook("onClose", async () => projects.close());
    const resources = createResourceLoader({ alexHome: options.home });
    app.decorate("resources", resources);
    app.decorate(
      "files",
      createFileSearch({ createEnv: environments.createEnv }),
    );
    const agent = await openAgent({
      createEnv: environments.createEnv,
      home: options.home,
      resources,
      models: providers.models,
      settings: agentSettings(settings),
      onReport: (report) =>
        app.log.error({ err: report.error, kind: report.kind }, "Agent report"),
    });
    app.addHook("onClose", async () => agent.close());
    app.decorate("agent", agent);
    const scratch = createScratchStore(options.home);
    app.decorate("scratch", scratch);
    app.decorate(
      "conversations",
      createConversationService({
        agent,
        models: providers.models,
        projects,
        scratch,
        resources,
      }),
    );
    // Crash cleanup only; a failure must not keep Alex from starting.
    await scratchPaths(agent)
      .then((paths) => scratch.sweepScratch(paths))
      .catch((err: unknown) =>
        app.log.warn({ err }, "Unable to sweep scratch folders"),
      );
    app.decorate("settings", settings);
    app.decorate("meta", meta);
    originGuard(app, options.allowedHosts);
    app.setErrorHandler((error, request, reply) => {
      const { status, error: body, expected } = toApiError(error);
      if (!expected) request.log.error({ err: error }, "Request failed");
      return reply.code(status).send({ error: body });
    });
    await app.register(websocket, {
      options: { maxPayload: MAX_SOCKET_PAYLOAD_BYTES },
      preClose: async () => terminateSockets(app),
    });
    healthRoutes(app);
    conversationRoutes(app);
    directoryRoutes(app);
    projectRoutes(app);
    providerRoutes(app);
    loginRoutes(app);
    settingsRoutes(app);
    resourceRoutes(app);
    socketHub(app, agent);
    await serveWeb(app, options.webDist);
    return app;
  } catch (error) {
    await app.close();
    throw error;
  }
}

declare module "fastify" {
  interface FastifyInstance {
    conversations: ConversationService;
    resources: ResourceLoader;
    files: FileSearch;
    scratch: ScratchStore;
    projects: Projects;
    providers: ProviderService;
    logins: Logins;
    agent: Agent;
    settings: Awaited<ReturnType<typeof createSettingsStore>>;
    meta: ReturnType<typeof createMetaStore>;
  }
}
