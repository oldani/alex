// The MCP plugin's server facet: the MCP data (the owner's servers in a table, the leases of conversation workers, the
// supervisor of instances, the OAuth sign-ins and their tokens), its view per principal (a worker's: its lease and
// calls, released when the view ends; the owner's: configuration, instances, restarts, sign-ins), and the sign-in
// callback route browsers return to.
import {
  arr,
  bool,
  defineFacet,
  defineDocument,
  grantBy,
  isOwner,
  ungranted,
  defineTable,
  domainError,
  followNative,
  forbidden,
  int,
  invalid,
  json,
  obj,
  ownerMethods,
  query,
  requireOwner,
  signalOf,
  str,
  type Ctx,
  type ConversationId,
} from "@alex/app/v1";
import { BACKGROUND_CONTEXT } from "@alex/app/v1/node";
import { Http, linkOrigin, ServerInfo } from "@alex/app/v1/server";
import { mcpNamespace } from "@earendil-works/pi-mcp";
import type { McpOAuthState } from "@earendil-works/pi-mcp/oauth";
import { unsafe } from "@earendil-works/pi-schema";
import {
  parseImport,
  problemOf,
  redact,
  withSecrets,
  type ServerRow,
} from "./config.ts";
import {
  InstanceSchema,
  MAX_SERVERS,
  Mcp,
  MCP_OWNER,
  MCP_WORKER,
  McpData,
  ServerConfig,
} from "./contract.ts";
import { Instances } from "./instances.ts";
import { heldLease, lease, release } from "./leases.ts";
import { oauthServerOf, place, type OAuthServer } from "./placement.ts";
import { resultPage, SignIns, type SignInRedirect } from "./sign-in.ts";
import { RECONNECT, SIGN_IN_TIMEOUT_MS, VIEW_LINGER_MS } from "./timing.ts";

/** The owner's servers. */
const Servers = defineTable("servers", {
  version: 1,
  columns: {
    name: str(),
    enabled: bool(),
    config: json(ServerConfig, { version: 1 }),
  },
  key: ["name"],
});
/** Each HTTP server's OAuth state (client, tokens, a pending sign-in's verifier), as pi-mcp saves it. */
const Tokens = defineTable("oauth_tokens", {
  version: 1,
  columns: {
    server: str(),
    state: json(unsafe<McpOAuthState>({ type: "object" }), { version: 1 }),
  },
  key: ["server"],
});
/** The leases of conversation workers, in memory: kept across a reload, so the new supervisor starts what they use. */
const Leases = defineDocument("alex.mcp.leases", {
  schema: obj({
    leases: arr(
      obj({
        conversation: str<ConversationId>(),
        cwd: str(),
        generation: int(),
        incarnation: str(),
      }),
    ),
  }),
  version: 1,
  initial: () => ({ leases: [] }),
});
/** The instances as last listed, in memory: after a reload, their tools stay listed until their servers answer. */
const Memento = defineDocument("alex.mcp.memento", {
  schema: obj({ instances: arr(InstanceSchema) }),
  version: 1,
  initial: () => ({ instances: [] }),
});

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];
const CALLBACK_PATH = "/mcp/callback";

export default defineFacet((host, facet) => {
  host.serve(McpData, (_, self) => {
    const info = self.get(ServerInfo, {});
    const servers = self.table(Servers);
    const tokens = self.table(Tokens);
    const rows = self.query(servers, query(Servers), 1000);
    const leased = self.document(Leases);
    const memento = self.document(Memento);
    const signIns = self.open(
      async () =>
        new SignIns(
          {
            load: async (server) =>
              (await tokens.get({ server }, BACKGROUND_CONTEXT))?.state,
            save: async (server, state, current) => {
              // Checked on the object's line: a sign-out or edit committed before this saves nothing.
              await self.tx((tx) => {
                if (current()) tx.put(tokens, { server, state });
              }, BACKGROUND_CONTEXT);
            },
            remove: async (server) => {
              await self.tx(
                (tx) => tx.delete(tokens, { server }),
                BACKGROUND_CONTEXT,
              );
            },
          },
          (server) => instances.value.restart(server),
          SIGN_IN_TIMEOUT_MS,
        ),
      (opened) => opened.close(),
    );
    const instances = self.open(
      async () =>
        new Instances(RECONNECT, memento.value.instances, (server) =>
          signIns.value.authProvider(server),
        ),
      (opened) => opened.close(),
    );
    const listed = followNative(
      self,
      (changed) => {
        const stops = [
          instances.value.subscribe(changed),
          signIns.value.subscribe(changed),
        ];
        return () => {
          for (const stop of stops) stop();
        };
      },
      () => ({
        instances: instances.value.list(),
        signIns: signIns.value.list(),
      }),
    );
    // Keeps the tools as last listed for a reload's supervisor (instances closing change nothing listed).
    self.on(listed, async ({ value }, ctx) => {
      const listing = (instance: (typeof value.instances)[number]) =>
        JSON.stringify([instance.tools, instance.instructions ?? null]);
      const remembered = new Map(
        memento.value.instances.map((i) => [i.id, listing(i)]),
      );
      if (value.instances.some((i) => remembered.get(i.id) !== listing(i)))
        await memento.change((draft) => {
          draft.instances = value.instances;
        }, ctx);
    });
    const placement = () => place(rows.value, leased.value.leases);
    // The servers and leases as they are, then every change of them, start and close instances; methods that
    // change leases reconcile at once too, so a call right after `lease` finds its instance.
    const inputs = self.derive([rows, leased], ([configured, { leases }]) => ({
      rows: configured,
      leases,
    }));
    self.on(inputs, async ({ value }) =>
      instances.value.reconcile(place(value.rows, value.leases)),
    );
    type Tx = Parameters<Parameters<typeof self.tx>[0]>[0];
    /** Every configured server's name, read in the transaction that decides by them. */
    const namesIn = async (tx: Tx) => {
      const found: string[] = [];
      for await (const r of tx.rows(servers, query(Servers)))
        found.push(r.name);
      return found;
    };
    const row = (name: string) => {
      const found = rows.value.find((r) => r.name === name);
      if (!found)
        throw domainError("mcp_server_not_found", `No MCP server "${name}"`);
      return found;
    };
    const oauthServer = (name: string): OAuthServer => {
      const saved = row(name);
      const oauth = oauthServerOf(saved);
      if (oauth !== undefined) return oauth;
      throw invalid(
        "args",
        saved.config.kind === "http"
          ? `"${name}" has an Authorization header: it doesn't sign in`
          : `"${name}" doesn't sign in`,
      );
    };
    const reconcile = () => instances.value.reconcile(placement());
    return {
      servers: self.derive([rows], ([configured]) =>
        configured
          .map((r) => redact(r as ServerRow))
          .sort((a, b) => (a.name < b.name ? -1 : 1)),
      ),
      instances: self.derive([listed], ([value]) => value.instances),
      signIns: self.derive([listed], ([value]) => value.signIns),
      leases: self.derive([inputs], ([value]) =>
        [...place(value.rows, value.leases).leases].map(
          ([conversation, used]) => ({
            conversation,
            instances: [...used.values()],
          }),
        ),
      ),
      upsert: async ({ previous, name, enabled, config }, ctx) => {
        await self.tx(async (tx) => {
          const stored =
            previous === null
              ? undefined
              : await tx.get(servers, { name: previous });
          if (previous !== null && !stored)
            throw domainError(
              "mcp_server_not_found",
              `No MCP server "${previous}"`,
            );
          const merged = withSecrets(config, stored?.config);
          const others = (await namesIn(tx)).filter((n) => n !== previous);
          if (previous === null && others.length >= MAX_SERVERS)
            throw invalid(
              "args",
              `Alex keeps at most ${MAX_SERVERS} MCP servers`,
            );
          const problem = problemOf(name, merged, others);
          if (problem !== undefined) throw invalid("args", problem);
          // In-flight sign-ins and refreshes of the old configuration save nothing.
          if (previous !== null) signIns.value.invalidate(previous);
          signIns.value.invalidate(name);
          if (previous !== null && previous !== name) {
            await tx.delete(servers, { name: previous });
            const signedIn = await tx.get(tokens, { server: previous });
            if (signedIn) {
              await tx.delete(tokens, { server: previous });
              await tx.put(tokens, { server: name, state: signedIn.state });
            }
          }
          await tx.put(servers, { name, enabled, config: merged });
        }, ctx);
        return null;
      },
      remove: async ({ name }, ctx) => {
        row(name);
        await self.tx(async (tx) => {
          signIns.value.invalidate(name);
          await tx.delete(servers, { name });
          await tx.delete(tokens, { server: name });
        }, ctx);
        return null;
      },
      setEnabled: async ({ name, enabled }, ctx) => {
        await self.tx(async (tx) => {
          if (!(await tx.get(servers, { name })))
            throw domainError(
              "mcp_server_not_found",
              `No MCP server "${name}"`,
            );
          await tx.update(servers, { name }, { enabled });
        }, ctx);
        return null;
      },
      importJson: async ({ text }, ctx) => {
        return self.tx(async (tx) => {
          const existing = await namesIn(tx);
          const parsed = parseImport(text, existing);
          const room = Math.max(0, MAX_SERVERS - existing.length);
          const added = parsed.servers.slice(0, room);
          for (const server of added) tx.put(servers, server);
          return {
            added: added.map((s) => s.name),
            skipped: [
              ...parsed.skipped,
              ...parsed.servers.slice(room).map((s) => ({
                name: s.name,
                reason: `Alex keeps at most ${MAX_SERVERS} MCP servers`,
              })),
            ],
          };
        }, ctx);
      },
      restart: async ({ name }) => {
        row(name);
        instances.value.restart(name);
        return null;
      },
      lease: async ({ cwd, ...caller }, ctx) => {
        let refused: string | undefined;
        // Decided on the object's line: two generations' concurrent calls see each other's leases.
        await leased.change((draft) => {
          const result = lease(draft.leases, caller, cwd);
          if (result.kind === "refused") refused = result.reason;
          else draft.leases = result.leases;
        }, ctx);
        if (refused !== undefined) throw forbidden(refused);
        reconcile();
        return null;
      },
      releaseLease: async ({ conversation }, ctx) => {
        await leased.change((draft) => {
          draft.leases = release(draft.leases, conversation);
        }, ctx);
        reconcile();
        return null;
      },
      call: async ({ server, instance, tool, args, ...caller }, ctx) => {
        const held = heldLease(leased.value.leases, caller);
        if (held.kind === "stale")
          throw forbidden(
            "Another worker of this conversation holds its MCP servers",
          );
        if (held.kind === "none")
          throw domainError(
            "mcp_not_connected",
            "This conversation has no MCP servers yet",
          );
        const id = placement().leases.get(caller.conversation)?.get(server);
        if (id === undefined)
          throw domainError(
            "mcp_server_not_found",
            `MCP server "${server}" isn't configured or is off`,
          );
        // An edit replaced the instance that listed this tool: its call must not reach the new one.
        if (id !== instance)
          throw domainError(
            "mcp_server_not_found",
            `MCP server "${server}" changed since its tools were listed: look them up again with api("${mcpNamespace(server)}")`,
          );
        return instances.value.call(id, tool, args, signalOf(ctx));
      },
      signIn: async ({ server, origin }) => {
        const redirect = redirectFor(
          origin,
          info.allowedHosts.value,
          info.publicUrl.value,
        );
        try {
          return await signIns.value.begin(oauthServer(server), redirect);
        } catch (error) {
          throw asSignInError(error);
        }
      },
      paste: async ({ id, redirectUrl }) => {
        await signIns.value.paste(id, redirectUrl);
        return null;
      },
      cancelSignIn: async ({ id }) => {
        signIns.value.cancel(id);
        return null;
      },
      signOut: async ({ name }) => {
        oauthServer(name);
        await signIns.value.signOut(name);
        return null;
      },
      completeSignIn: ({ state, code, iss, error }) =>
        signIns.value.complete(
          error !== undefined || code === undefined
            ? {
                kind: "error",
                state,
                error: error ?? "The authorization response has no code",
              }
            : {
                kind: "code",
                state,
                code,
                ...(iss === undefined ? {} : { iss }),
              },
        ),
    };
  });
  host.serve(
    Mcp,
    (_, principal, _admitted, self) => {
      const data = self.get(McpData, {});
      if (principal.kind === "worker") {
        const { conversation } = principal;
        // One view serves every generation of the conversation's worker: each call names its own.
        const caller = (ctx: Ctx) => {
          const worker = ctx.principal;
          if (worker?.kind !== "worker" || worker.conversation !== conversation)
            throw forbidden("Worker required");
          return {
            conversation,
            generation: worker.generation,
            incarnation: ctx.incarnation,
          };
        };
        // When the view ends (no worker of the conversation holds it, and the linger passed), its lease goes. A
        // reload keeps it.
        self.open(
          async () => null,
          async (_value, reason, context) => {
            if (reason.kind === "end")
              await data.releaseLease({ conversation }, context);
          },
        );
        const leased = self.derive(
          [data.instances, data.leases],
          ([instances, leases]) => {
            const used = new Set(
              leases.find((l) => l.conversation === conversation)?.instances ??
                [],
            );
            // The model may read what a worker gets: no stderr.
            return instances
              .filter((i) => used.has(i.id))
              .map(({ error: _error, ...instance }) => instance);
          },
        );
        return {
          ...ungranted(MCP_OWNER),
          leased: () => leased,
          lease: ({ cwd }, ctx: Ctx) =>
            data.lease({ ...caller(ctx), cwd }, ctx),
          call: ({ server, instance, tool, args }, ctx: Ctx) =>
            data.call({ ...caller(ctx), server, instance, tool, args }, ctx),
        };
      }
      requireOwner(principal);
      return {
        ...ungranted(MCP_WORKER),
        servers: () => data.servers,
        instances: () => data.instances,
        signIns: () => data.signIns,
        ...ownerMethods(data, [
          "upsert",
          "remove",
          "setEnabled",
          "importJson",
          "restart",
          "signIn",
          "paste",
          "cancelSignIn",
          "signOut",
        ]),
      };
    },
    {
      linger: VIEW_LINGER_MS,
      admit: grantBy((p) =>
        isOwner(p) ? ["owner"] : p.kind === "worker" ? ["worker"] : [],
      ),
    },
  );
  facet.contribute(Http, {
    routes: {
      // The authorization server sends the owner's browser back here: a top-level navigation from its site.
      [`GET ${CALLBACK_PATH}`]: {
        page: true,
        handler: async (request, ctx) => {
          const params = request.query;
          const state = params.get("state");
          if (state === null)
            return page(
              400,
              "Sign-in not finished",
              "The authorization response has no state.",
            );
          const [code, iss, error] = [
            params.get("code"),
            params.get("iss"),
            params.get("error"),
          ];
          try {
            const data = await ctx.get(McpData, {});
            const { server } = await data.completeSignIn(
              {
                state,
                ...(code === null ? {} : { code }),
                ...(iss === null ? {} : { iss }),
                ...(error === null
                  ? {}
                  : { error: params.get("error_description") ?? error }),
              },
              ctx,
            );
            return page(
              200,
              `Signed in to ${server}`,
              "You can close this page.",
            );
          } catch (failure) {
            return page(
              400,
              "Couldn't sign in",
              failure instanceof Error ? failure.message : String(failure),
            );
          }
        },
      },
    },
  });
});

/** An HTML answer with its own strict CSP. */
function page(status: number, title: string, message: string) {
  return {
    kind: "html" as const,
    status,
    body: resultPage(title, message),
    headers: {
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      "Cache-Control": "no-store",
    },
  };
}

/**
 * Where a sign-in started on a page at `origin` returns: a loopback page's browser runs on this computer, so a loopback
 * callback; any other comes back to this server's callback route on that origin, which must be one Alex serves.
 */
function redirectFor(
  origin: string,
  allowedHosts: readonly string[],
  publicUrl: string | null,
): SignInRedirect {
  const base = linkOrigin(origin);
  if (base === undefined) throw invalid("args", "Invalid page origin");
  const url = new URL(base);
  if (LOOPBACK.includes(url.hostname)) return { kind: "loopback" };
  if (!allowedHosts.includes(url.host) && base !== publicUrl)
    throw forbidden("This page's origin isn't one Alex serves");
  return { kind: "route", url: base + CALLBACK_PATH };
}

/** A failed discovery or exchange as the owner's error, with its message. */
function asSignInError(error: unknown) {
  if (error instanceof Error && "code" in error) return error;
  return domainError(
    "mcp_sign_in",
    error instanceof Error ? error.message : String(error),
  );
}
