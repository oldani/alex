import Fastify, { type FastifyServerOptions } from "fastify";
import websocket from "@fastify/websocket";
import type { Models, Provider } from "@earendil-works/pi-ai/models";
import { isLoopback, prepareHome, type Config } from "./config.js";
import { openAlexDb } from "./db/alex-db.js";
import { settingsRoutes } from "./routes/settings.js";
import { userSettings, createSettingsStore } from "./settings/settings.js";
import { createMetaStore } from "./settings/meta.js";
import { openAgent, type Agent } from "./agent/index.js";
import { originGuard } from "./http/origin-guard.js";
import { toApiError } from "./http/errors.js";
import { serveWeb } from "./http/static.js";
import { healthRoutes } from "./routes/health.js";
import { socketHub, terminateSockets } from "./socket/hub.js";
import { createLogins } from "./providers/logins.js";
import { loginRoutes } from "./routes/logins.js";
import { providerRoutes } from "./routes/providers.js";
import { SqliteCredentialStore } from "./providers/credential-store.js";
import {
  createProviderModels,
  createProviderService,
} from "./providers/models.js";

const MAX_SOCKET_PAYLOAD_BYTES = 64 * 1024;

export async function createApp(
  options: Config & {
    models?: Models;
    providers?: readonly Provider[];
    logger?: FastifyServerOptions["logger"];
  },
) {
  const secrets = [
    "key",
    "apiKey",
    "token",
    "access",
    "refresh",
    "authorization",
  ];
  const app = Fastify({
    logger:
      options.logger === false
        ? false
        : {
            ...(typeof options.logger === "object" ? options.logger : {}),
            redact: secrets.flatMap((name) => [
              name,
              `*.${name}`,
              `req.headers.${name}`,
              `req.body.${name}`,
            ]),
          },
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
    const credentials = new SqliteCredentialStore(db, (id) =>
      app.log.warn({ providerId: id }, "Ignoring corrupt credential"),
    );
    const models =
      options.models ?? createProviderModels(credentials, options.providers);
    const providers = createProviderService(models, credentials);
    app.decorate("providers", providers);
    const logins = createLogins(providers, meta);
    app.decorate("logins", logins);
    app.addHook("onClose", async () => logins.close());
    app.addHook("onClose", async () => providers.close());
    const agent = await openAgent({
      home: options.home,
      models,
      settings: {},
      onReport: (report) =>
        app.log.error({ err: report.error, kind: report.kind }, "Agent report"),
    });
    app.addHook("onClose", async () => agent.close());
    app.decorate("agent", agent);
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
    providerRoutes(app);
    loginRoutes(app);
    settingsRoutes(app);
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
    providers: ReturnType<typeof createProviderService>;
    logins: ReturnType<typeof createLogins>;
    agent: Agent;
    settings: Awaited<ReturnType<typeof createSettingsStore>>;
    meta: ReturnType<typeof createMetaStore>;
  }
}
