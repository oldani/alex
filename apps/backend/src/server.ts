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
import { createHost, defineFacet, Server, serveKeyed } from "./app/v1/index.ts";
import { ServerInfo, OwnerAccesses } from "./app/v1/server.ts";
import { openPlugins, SERVER_PACKAGES } from "./hosts/plugins.ts";
import { OwnerAccess, privateWrite } from "./auth/owner-access.ts";
import { authRoutes } from "./auth/routes.ts";
import { webRoutes } from "./web/routes.ts";
import { readConfig, localOrigin, type Config } from "./config.ts";

const ctx = BACKGROUND_CONTEXT;
/** A fetch-only host in tests, a loopback listener in production. Always source-run, never an emitted backend bundle. */
export async function createServer(
  config: Config,
  options: { listen?: boolean; lock?: boolean; now?: () => number } = {},
) {
  await privateDirectory(config.home);
  const lock =
    options.lock === false
      ? undefined
      : await processLock(
          `alex:server:${await realpath(config.home)}`,
          withAbortSignal(AbortSignal.timeout(1000), ctx),
        );
  let cleanup: () => Promise<void> = async () => {
    await lock?.release();
  };
  try {
    const dir = join(config.home, "server");
    await privateDirectory(dir);
    const path = join(dir, "store.sqlite");
    await privateStore(path);
    const store = await openStore(
      sqliteBackend(await openNodeSqliteDatabase(path)),
      ctx,
    );
    cleanup = async () => {
      await store.close(ctx);
      await lock?.release();
    };
    const host = createHost({
      address: Server(),
      principal: { kind: "server" },
      store,
      compression: nodeCompression,
      onError: (error) => console.error("host", error),
    });
    cleanup = async () => {
      await host.close(ctx);
      await store.close(ctx);
      await lock?.release();
    };
    const access = await OwnerAccess.open(config.home, options.now);
    const http = createHttp(
      host,
      {
        ...(options.listen === false
          ? {}
          : { listen: { host: config.host, port: config.port } }),
        links: { path: "/chord", options: { maxPayload: 4 * 1024 * 1024 } },
        onError: (error) => console.error("http", error),
      },
      ctx,
    );
    const plugins = openPlugins();
    let closing: Promise<void> | undefined;
    const close = () =>
      (closing ??= (async () => {
        const errors: unknown[] = [];
        // Drain HTTP before sealing hosts. Still release every resource if one close fails.
        for (const stop of [
          () => http.close(ctx),
          () => host.close(ctx),
          () => store.close(ctx),
          () => plugins.close(),
          () => access.close(),
          () => lock?.release(),
        ]) {
          try {
            await stop();
          } catch (error) {
            errors.push(error);
          }
        }
        if (errors.length)
          throw new AggregateError(errors, "Server shutdown failed");
      })());
    cleanup = close;
    const core = defineFacet((facets, self) => {
      serveKeyed(facets, OwnerAccesses);
      facets.serve(ServerInfo, () => ({
        home: constant(config.home),
        port: constant(config.port),
        publicUrl: constant(config.publicUrl ?? null),
        allowedHosts: constant(config.allowedHosts),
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
        await access.used(session.id);
        // A concurrent sign-out during the write must not authenticate a revoked device.
        return access.session(request, config.port)
          ? { kind: "owner", device: session.id }
          : undefined;
      });
      self.contribute(Http, {
        hosts: config.allowedHosts,
        // Vite rewrites Host to the backend and supplies these fixed headers on loopback only.
        relays: [
          {
            name: "alex.vite",
            verify: (request) =>
              request.headers.get("x-alex-vite") === "1" &&
              request.headers.get("x-forwarded-host") === "localhost:5173" &&
              request.headers.get("x-forwarded-proto") === "http"
                ? { origin: "http://localhost:5173" }
                : undefined,
          },
        ],
        csp: {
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
    return { host, http, store, plugins, access, close };
  } catch (error) {
    await cleanup();
    throw error;
  }
}
async function main() {
  const config = readConfig(process.env);
  const server = await createServer(config);
  try {
    const token = server.access.issueToken();
    await privateWrite(join(config.home, "owner-token.txt"), `${token}\n`);
    process.stdout.write(`Alex: open ${localOrigin(config)}/owner#${token}\n`);
    if (process.env.NODE_ENV !== "production")
      process.stdout.write(`Dev: open http://localhost:5173/owner#${token}\n`);
    if (config.publicUrl)
      process.stdout.write(`Alex: open ${config.publicUrl}/owner#${token}\n`);
    let closing = false;
    const shutdown = () => {
      if (closing) return;
      closing = true;
      void server.close().catch((error) => {
        console.error(error);
        process.exitCode = 1;
      });
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  } catch (error) {
    await server.close();
    throw error;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  void main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
