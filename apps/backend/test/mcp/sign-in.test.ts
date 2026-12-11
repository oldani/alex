// MCP OAuth sign-ins against a fake authorization server whose MCP server takes only the tokens it issued. Adapted
// from pi/apps/p2/test/p2/mcp-sign-in.test.ts (MIT).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { until } from "@alex/app/v1";
import type { Instance } from "#plugins/mcp/contract.ts";
import { ctx, asConversationId } from "#support/chord.ts";
import { mcpFixture } from "#support/mcp.ts";

/** An authorization server with an MCP server at `/mcp`: discovery, dynamic client registration, PKCE. */
async function authorizationServer(t: { after(fn: () => unknown): void }) {
  const challenges = new Map<string, string>();
  const accessTokens = new Set<string>();
  const refreshTokens = new Set<string>();
  let issued = 0;
  /** Told the token of the next request to the MCP server. */
  const mcpWaiters: ((token: string) => void)[] = [];
  /** While set, token requests wait for it; `requested` resolves once one does. */
  let held: { release: Promise<void>; requested: () => void } | undefined;
  const json = (response: ServerResponse, status: number, body: unknown) =>
    response
      .writeHead(status, { "content-type": "application/json" })
      .end(JSON.stringify(body));
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", origin);
    const body = await read(request);
    switch (url.pathname) {
      case "/.well-known/oauth-protected-resource/mcp":
        return json(response, 200, {
          resource: `${origin}/mcp`,
          authorization_servers: [origin],
        });
      case "/.well-known/oauth-authorization-server":
        return json(response, 200, {
          issuer: origin,
          authorization_endpoint: `${origin}/authorize`,
          token_endpoint: `${origin}/token`,
          registration_endpoint: `${origin}/register`,
          response_types_supported: ["code"],
          code_challenge_methods_supported: ["S256"],
          token_endpoint_auth_methods_supported: ["none"],
        });
      case "/register":
        return json(response, 201, {
          ...(JSON.parse(body) as object),
          client_id: "client-1",
        });
      case "/authorize": {
        const code = `code-${challenges.size + 1}`;
        challenges.set(code, url.searchParams.get("code_challenge") ?? "");
        const redirect = new URL(url.searchParams.get("redirect_uri") ?? "");
        redirect.searchParams.set("code", code);
        redirect.searchParams.set("state", url.searchParams.get("state") ?? "");
        return response.writeHead(302, { location: redirect.href }).end();
      }
      case "/token": {
        if (held) {
          held.requested();
          await held.release;
        }
        const params = new URLSearchParams(body);
        const verifier = createHash("sha256")
          .update(params.get("code_verifier") ?? "")
          .digest("base64url");
        const valid =
          params.get("grant_type") === "refresh_token"
            ? refreshTokens.delete(params.get("refresh_token") ?? "")
            : challenges.get(params.get("code") ?? "") === verifier;
        if (!valid) return json(response, 400, { error: "invalid_grant" });
        issued++;
        accessTokens.add(`access-${issued}`);
        refreshTokens.add(`refresh-${issued}`);
        return json(response, 200, {
          access_token: `access-${issued}`,
          refresh_token: `refresh-${issued}`,
          token_type: "Bearer",
        });
      }
      case "/mcp": {
        const token =
          request.headers.authorization?.replace(/^Bearer /, "") ?? "";
        for (const waiter of mcpWaiters.splice(0)) waiter(token);
        if (!accessTokens.has(token))
          return response
            .writeHead(401, {
              "www-authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
            })
            .end();
        if (request.method !== "POST") return response.writeHead(405).end();
        const message = JSON.parse(body) as { id?: number; method: string };
        if (message.id === undefined) return response.writeHead(202).end();
        const result =
          message.method === "initialize"
            ? {
                protocolVersion: "2025-06-18",
                capabilities: { tools: {} },
                serverInfo: { name: "oauth-fixture", version: "1.0.0" },
              }
            : message.method === "tools/list"
              ? { tools: [{ name: "whoami", inputSchema: { type: "object" } }] }
              : { content: [{ type: "text", text: token }] };
        return json(response, 200, { jsonrpc: "2.0", id: message.id, result });
      }
      default:
        return response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url: `${origin}/mcp`,
    /** The token the next request to the MCP server carries ("" for none). */
    nextMcpToken: () =>
      new Promise<string>((resolve) => mcpWaiters.push(resolve)),
    /** Holds token requests until the returned release; `requested` resolves when one waits. */
    holdTokens() {
      let release = () => {};
      let requested = () => {};
      const waiting = new Promise<void>((resolve) => (requested = resolve));
      held = {
        release: new Promise<void>((resolve) => (release = resolve)),
        requested,
      };
      return {
        requested: waiting,
        release: () => {
          held = undefined;
          release();
        },
      };
    },
  };
}

async function read(request: IncomingMessage): Promise<string> {
  let body = "";
  for await (const chunk of request) body += String(chunk);
  return body;
}

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

const docs = (instances: readonly Instance[]) =>
  instances.find((i) => i.server === "docs");

test("an HTTP server signs in with OAuth by pasting the redirect URL, and signs out", async (t) => {
  const oauth = await authorizationServer(t);
  const f = await mcpFixture();
  t.after(() => f.close());
  const { owner } = f;
  // A fixed callback port keeps the registered client across sign-ins, so stored tokens refresh without a browser.
  const port = await freePort();
  await owner.importJson(
    {
      text: JSON.stringify({
        mcpServers: { docs: { url: oauth.url, oauth: { callbackPort: port } } },
      }),
    },
    ctx,
  );
  const waiting = docs(
    await until(owner.instances, (l) => docs(l)?.status === "sign-in", ctx),
  );
  assert.equal(waiting?.oauth, true);
  // A page on another host must be one Alex serves.
  await assert.rejects(
    owner.signIn({ server: "docs", origin: "https://elsewhere.example" }, ctx),
    /origin/,
  );
  const start = await owner.signIn(
    { server: "docs", origin: "http://127.0.0.1:3000" },
    ctx,
  );
  assert.equal(start.kind, "redirect");
  const [flow] = await until(owner.signIns, (l) => l.length === 1, ctx);
  assert.equal(flow?.via, "loopback");
  const id = flow?.id ?? "";
  // The browser can't reach this computer: the owner pastes where the authorization server sent it.
  const authorized = await fetch(start.kind === "redirect" ? start.url : "", {
    redirect: "manual",
  });
  const back = authorized.headers.get("location") ?? "";
  await assert.rejects(
    owner.paste({ id: id, redirectUrl: "http://127.0.0.1:1/other" }, ctx),
  );
  await owner.paste({ id: id, redirectUrl: back }, ctx);
  const connected = docs(
    await until(owner.instances, (l) => docs(l)?.status === "connected", ctx),
  );
  assert.deepEqual(
    connected?.tools.map((tool) => tool.name),
    ["whoami"],
  );
  assert.deepEqual(await until(owner.signIns, (l) => l.length === 0, ctx), []);
  // A worker's call goes out with the token; neither view shows it.
  const worker = await f.worker(asConversationId("c1"));
  t.after(() => worker.close());
  await worker.view.lease({ cwd: f.home }, ctx);
  await until(worker.view.leased, (l) => docs(l)?.status === "connected", ctx);
  const result = await worker.call("docs", "whoami");
  assert.match(JSON.stringify(result.content), /access-1/);
  assert.doesNotMatch(
    JSON.stringify([owner.servers.value, owner.instances.value]),
    /access-1/,
  );
  // Signing out forgets the tokens: the server waits for a sign-in again.
  await owner.signOut({ name: "docs" }, ctx);
  await until(owner.instances, (l) => docs(l)?.status === "sign-in", ctx);

  // An exchange still running when the owner signs out saves nothing.
  const origin = "http://127.0.0.1:3000";
  const again = await owner.signIn({ server: "docs", origin }, ctx);
  const [next] = await until(owner.signIns, (l) => l.length === 1, ctx);
  const hold = oauth.holdTokens();
  const redirected = await fetch(again.kind === "redirect" ? again.url : "", {
    redirect: "manual",
  });
  const pasting = owner.paste(
    {
      id: next?.id ?? "",
      redirectUrl: redirected.headers.get("location") ?? "",
    },
    ctx,
  );
  await hold.requested;
  await owner.signOut({ name: "docs" }, ctx);
  hold.release();
  await assert.rejects(pasting, /cancelled/);
  // Nothing was saved: reconnecting sends no token.
  const sent = oauth.nextMcpToken();
  await owner.restart({ name: "docs" }, ctx);
  assert.equal(await sent, "");

  // Sign-in follows the saved configuration: an off server signs in too.
  await owner.setEnabled({ name: "docs", enabled: false }, ctx);
  await until(owner.instances, (l) => !docs(l), ctx);
  assert.equal(
    (await owner.signIn({ server: "docs", origin }, ctx)).kind,
    "redirect",
  );
  // A stored header goes only to the server it was entered for.
  const edit = (url: string, value: string | null) =>
    owner.upsert(
      {
        previous: "docs",
        name: "docs",
        enabled: false,
        config: {
          kind: "http",
          url,
          headers: [{ key: "X-Team", value }],
          oauth: { clientId: null, scope: null, callbackPort: port },
          shared: true,
          timeoutSeconds: null,
          description: null,
        },
      },
      ctx,
    );
  await edit(oauth.url, "platform");
  await edit(`${oauth.url}?v=2`, null);
  await assert.rejects(
    edit("https://elsewhere.example/mcp", null),
    /Enter "X-Team" again/,
  );
});
