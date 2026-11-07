import Fastify from "fastify";
import websocket from "@fastify/websocket";
import { createModels, type Models } from "@earendil-works/pi-ai/models";
import { prepareHome, type Config } from "./config.js";
import { openAlexDb } from "./db/alex-db.js";
import { createSettingsStore } from "./settings/settings.js";
import { createMetaStore } from "./settings/meta.js";
import { openAgent } from "./agent/index.js";
import { originGuard } from "./http/origin-guard.js";
import { HttpError } from "./http/errors.js";
import { serveWeb } from "./http/static.js";
import { healthRoutes } from "./routes/health.js";
import { socketHub } from "./socket/hub.js";

export async function createApp(
  options: Config & { models?: Models; logger?: boolean },
) {
  const app = Fastify({ logger: options.logger ?? true });
  try {
    await prepareHome(options.home, (message) => app.log.warn(message));
    if (!["127.0.0.1", "::1", "localhost"].includes(options.host))
      app.log.warn(
        "Alex is reachable from your network without a login; prefer tailscale serve",
      );
    const db = await openAlexDb(options.home);
    app.addHook("onClose", async () => db.close());
    const settings = await createSettingsStore(db, [], (message) =>
      app.log.warn(message),
    );
    const meta = createMetaStore(db);
    const agent = await openAgent({
      home: options.home,
      models: options.models ?? createModels(),
      settings: {},
      onReport: (report) =>
        app.log.error({ err: report.error, kind: report.kind }, "Agent report"),
    });
    app.decorate("agent", agent);
    app.decorate("settings", settings);
    app.decorate("meta", meta);
    app.addHook("onClose", async () => agent.close());
    originGuard(app, options.allowedHosts);
    app.setErrorHandler((error, request, reply) => {
      if (error instanceof HttpError)
        return reply.code(error.status).send(error.body);
      if (
        error instanceof Error &&
        "statusCode" in error &&
        typeof error.statusCode === "number" &&
        error.statusCode >= 400 &&
        error.statusCode < 500
      )
        return reply
          .code(error.statusCode)
          .send({ error: { code: "bad_request", message: error.message } });
      request.log.error({ err: error }, "Request failed");
      return reply.code(500).send({
        error: { code: "internal", message: "Internal server error" },
      });
    });
    await app.register(websocket, { options: { maxPayload: 64 * 1024 } });
    healthRoutes(app);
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
    agent: Awaited<ReturnType<typeof openAgent>>;
    settings: Awaited<ReturnType<typeof createSettingsStore>>;
    meta: ReturnType<typeof createMetaStore>;
  }
}
