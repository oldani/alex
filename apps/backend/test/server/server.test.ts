import assert from "node:assert/strict";
import { until, expectGranted } from "@alex/app/v1";
import test from "node:test";
import { mkdir, writeFile, symlink, stat } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import WebSocket from "ws";
import { createServer } from "#src/server.ts";
import { temporaryHome, clientOf, ctx } from "#support/chord.ts";
import { Settings, SETTINGS_OWNER } from "#plugins/settings/contract.ts";
import { Devices } from "#plugins/devices/contract.ts";
import { Projects } from "#plugins/projects/contract.ts";
import { localOwnerProof } from "#src/auth/owner-access.ts";
import { readFile } from "node:fs/promises";

test("Chord HTTP: owner gate, public install files, tokens, origin/host admission, nonced pages and safe static files", async (t) => {
  const temp = await temporaryHome();
  const dist = join(temp.home, "dist");
  await mkdir(join(dist, "assets"), { recursive: true });
  await writeFile(
    join(dist, "index.html"),
    "<html><script>window.theme=true</script><script src='/assets/x.js'></script></html>",
  );
  await writeFile(join(dist, "assets/x.js"), "window.asset=true");
  await writeFile(join(dist, "favicon.ico"), "fixture");
  await writeFile(join(dist, "manifest.webmanifest"), "{}");
  await mkdir(join(dist, "icons"));
  await writeFile(join(dist, "icons/icon-192.png"), "fixture");
  let now = Date.now();
  const server = await createServer(
    {
      home: temp.home,
      host: "127.0.0.1",
      port: 3000,
      allowedHosts: ["alex.example.test"],
      webDist: dist,
    },
    { listen: false, lock: false, now: () => now },
  );
  t.after(async () => {
    await server.close();
    await temp.close();
  });
  const connection = {
    localAddress: "127.0.0.1",
    localPort: 3000,
    remoteAddress: "127.0.0.1",
  };
  async function request(path: string, options: RequestInit = {}) {
    const response = await server.http.fetch(
      new Request(`http://localhost:3000${path}`, {
        ...options,
        headers: { Host: "localhost:3000", ...options.headers },
      }),
      connection,
    );
    return new Response(await response.arrayBuffer(), {
      status: response.status,
      headers: response.headers,
    });
  }
  const anon = await request("/");
  assert.equal(anon.status, 302);
  assert.equal(anon.headers.get("location"), "/signin");
  assert.equal((await request("/owner/session")).status, 401);
  assert.equal((await request("/favicon.ico")).status, 200);
  // Installing the app fetches these without the session cookie.
  const manifest = await request("/manifest.webmanifest");
  assert.equal(manifest.status, 200);
  assert.equal(
    manifest.headers.get("content-type"),
    "application/manifest+json",
  );
  assert.equal((await request("/icons/icon-192.png")).status, 200);
  const { token } = server.access.issueToken();
  const claim = await request("/owner", {
    method: "POST",
    headers: {
      Origin: "http://localhost:3000",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ token }),
  });
  assert.equal(claim.status, 303);
  const cookie = claim.headers.get("set-cookie");
  assert.ok(cookie);
  assert.equal(
    (
      await request("/owner", {
        method: "POST",
        body: JSON.stringify({ token }),
      })
    ).status,
    403,
  );
  const { token: expired } = server.access.issueToken();
  now += 600000;
  assert.equal(
    (
      await request("/owner", {
        method: "POST",
        body: JSON.stringify({ token: expired }),
      })
    ).status,
    403,
  );
  const page = await request("/c/abc", { headers: { Cookie: cookie } });
  assert.equal(page.status, 200);
  const html = await page.text();
  const nonce = /<script nonce="([^"]+)"/.exec(html)?.[1];
  assert.ok(nonce);
  assert.ok(
    page.headers.get("content-security-policy")?.includes(`'nonce-${nonce}'`),
  );
  assert.match(
    page.headers.get("content-security-policy") ?? "",
    /worker-src 'self'/,
  );
  assert.match(
    page.headers.get("content-security-policy") ?? "",
    /script-src [^;]*'wasm-unsafe-eval'/,
  );
  assert.ok(
    !page.headers.get("content-security-policy")?.includes("'unsafe-eval'"),
  );
  const js = await request("/assets/x.js", { headers: { Cookie: cookie } });
  assert.equal(js.status, 200);
  assert.equal(
    js.headers.get("content-type"),
    "text/javascript; charset=utf-8",
  );
  assert.match(js.headers.get("cache-control") ?? "", /immutable/);
  assert.equal(await js.text(), "window.asset=true");
  await symlink(join(temp.home, "owner-key"), join(dist, "assets/leak.js"));
  assert.equal(
    (await request("/assets/leak.js", { headers: { Cookie: cookie } })).status,
    403,
  );
  assert.notEqual(
    (await request("/../owner-key", { headers: { Cookie: cookie } })).status,
    200,
  );
  assert.equal(
    (await request("/missing.js", { headers: { Cookie: cookie } })).status,
    404,
  );
  assert.equal(
    (await request("/c/%E0", { headers: { Cookie: cookie } })).status,
    400,
  );
  assert.equal(
    (
      await request("/", {
        headers: {
          Cookie: cookie,
          "Sec-Fetch-Site": "same-site",
          "Sec-Fetch-Dest": "iframe",
        },
      })
    ).status,
    302,
  );
  assert.equal(
    (
      await request("/", {
        headers: {
          Cookie: cookie,
          "Sec-Fetch-Site": "cross-site",
          "Sec-Fetch-Mode": "navigate",
          "Sec-Fetch-Dest": "document",
        },
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await request("/", {
        headers: { Origin: "https://foreign.test", Cookie: cookie },
      })
    ).status,
    403,
  );
  assert.equal(
    (await request("/", { headers: { Host: "evil.test", Cookie: cookie } }))
      .status,
    403,
  );
  const challenged = await request("/owner/mint/challenge", { method: "POST" });
  const value = await challenged.json();
  const key = (await readFile(join(temp.home, "owner-key"), "utf8")).trim();
  const minted = await request("/owner/mint", {
    method: "POST",
    body: JSON.stringify({
      challenge: value.challenge,
      proof: localOwnerProof(key, 3000, value.challenge),
    }),
  });
  assert.equal(minted.status, 200);
  // There is no Vite relay: its headers no longer change the origin.
  const relayed = await request("/signin", {
    headers: {
      Host: "127.0.0.1:3000",
      "x-forwarded-host": "localhost:5173",
      "x-forwarded-proto": "http",
      "x-alex-vite": "1",
      Origin: "http://localhost:5173",
    },
  });
  assert.equal(relayed.status, 403);
  assert.equal(
    (await stat(join(temp.home, "server/store.sqlite"))).mode & 0o777,
    0o600,
  );
  // Loading providers does not create credentials before the first write.
  await assert.rejects(stat(join(temp.home, "auth.json")), { code: "ENOENT" });
  await request("/signout", { method: "POST", headers: { Cookie: cookie } });
  assert.equal(
    (await request("/", { headers: { Cookie: cookie } })).status,
    302,
  );
});

test("owners share settings; devices rename, add links, and revocation closes that device's live links, then rotation closes all", async (t) => {
  const temp = await temporaryHome();
  const server = await createServer(
    {
      home: temp.home,
      host: "127.0.0.1",
      port: 3000,
      allowedHosts: [],
      webDist: temp.home,
    },
    { listen: false, lock: false },
  );
  t.after(async () => {
    await server.close();
    await temp.close();
  });
  const cookie = await server.access.newSession(3000, false, "Browser");
  const session = server.access.session(
    { headers: new Headers({ cookie }) },
    3000,
  );
  assert.ok(session);
  const a = await clientOf(server.host, "device-a");
  const b = await clientOf(server.host, session.id);
  t.after(() => a.client.close(ctx));
  t.after(() => b.client.close(ctx));
  const ra = expectGranted(
    await a.client.get(Settings, {}, ctx),
    ...SETTINGS_OWNER,
  );
  const rb = expectGranted(
    await b.client.get(Settings, {}, ctx),
    ...SETTINGS_OWNER,
  );
  await ra.set({ key: "showThinking", value: true }, ctx);
  assert.equal(rb.values.value.showThinking, true);
  await assert.rejects(
    ra.set({ key: "defaultThinking", value: "wrong" } as never, ctx),
  );
  await ra.set({ key: "defaultThinking", value: null }, ctx);
  assert.equal(rb.values.value.defaultThinking, null);
  const devices = await b.client.get(Devices, {}, ctx);
  await devices.rename({ id: session.id, label: "Phone" }, ctx);
  assert.equal(
    devices.devices.value.find((d) => d.id === session.id)?.label,
    "Phone",
  );
  await assert.rejects(
    devices.addLink({ origin: "http://evil.test" }, ctx),
    /Invalid device link origin/,
  );
  const link = await devices.addLink({ origin: "http://localhost:3000" }, ctx);
  assert.ok(server.access.claim(new URL(link.url).hash.slice(1)));
  await devices.signOut({ id: "device-a" }, ctx);
  await until(ra.state, (state) => state.kind !== "live", ctx);
  assert.ok(rb.state.value.kind === "live");
  await rb.set({ key: "showThinking", value: false }, ctx);
  assert.equal(rb.values.value.showThinking, false);
  // Revoking this caller can end its method before the answer arrives.
  await devices.signOutAll(ctx).catch(() => {});
  await until(rb.state, (state) => state.kind !== "live", ctx);
});

test("the host store and owner sessions survive a restart, and older settings cells migrate", async (t) => {
  const temp = await temporaryHome();
  const config = {
    home: temp.home,
    host: "127.0.0.1",
    port: 3000,
    allowedHosts: [],
    webDist: temp.home,
  };
  let server = await createServer(config, { listen: false, lock: false });
  t.after(async () => {
    await server.close();
    await temp.close();
  });
  const cookie = await server.access.newSession(3000, false, "Laptop");
  const session = server.access.session(
    { headers: new Headers({ cookie }) },
    3000,
  );
  assert.ok(session);
  const first = await clientOf(server.host, session.id);
  const settings = expectGranted(
    await first.client.get(Settings, {}, ctx),
    ...SETTINGS_OWNER,
  );
  await settings.set({ key: "showThinking", value: true }, ctx);
  await settings.set({ key: "compaction", value: false }, ctx);
  const projects = await first.client.get(Projects, {}, ctx);
  const added = await projects.add(
    { path: temp.home, name: "Persisted project" },
    ctx,
  );
  await first.client.close(ctx);
  await server.close();
  // Older homes: a v3 compaction cell (an object) and a v4 cell still read.
  const store = new DatabaseSync(join(temp.home, "server", "store.sqlite"));
  const cells = store.prepare(
    'UPDATE "alex.settings-data:settings" SET value = ?, "value$v" = ? WHERE key = ?',
  );
  cells.run(
    JSON.stringify({
      key: "compaction",
      value: {
        enabled: false,
        reserveTokens: 16384,
        keepRecentTokens: 20000,
        backgroundTokens: 0,
      },
    }),
    3,
    "compaction",
  );
  cells.run(
    JSON.stringify({ key: "showThinking", value: true }),
    4,
    "showThinking",
  );
  store.close();
  server = await createServer(config, { listen: false, lock: false });
  const second = await clientOf(server.host, session.id);
  t.after(() => second.client.close(ctx));
  assert.ok(server.access.session({ headers: new Headers({ cookie }) }, 3000));
  const stored = expectGranted(
    await second.client.get(Settings, {}, ctx),
    ...SETTINGS_OWNER,
  ).values.value;
  assert.equal(stored.showThinking, true);
  assert.equal(stored.compaction, false);
  assert.equal(
    (await second.client.get(Projects, {}, ctx)).projects.value[0]?.id,
    added.id,
  );
});

test("anonymous real WebSocket upgrade is refused, and the same-home process lock times out", async (t) => {
  const temp = await temporaryHome();
  const config = {
    home: temp.home,
    host: "127.0.0.1",
    port: 0,
    allowedHosts: [],
    webDist: temp.home,
  };
  const server = await createServer(config);
  t.after(async () => {
    await server.close();
    await temp.close();
  });
  const { port } = await server.http.listening(ctx);
  const socket = new WebSocket(`ws://127.0.0.1:${port}/chord`);
  const refused = await new Promise<number>((resolve, reject) => {
    socket.once("unexpected-response", (_request, response) => {
      response.resume();
      socket.terminate();
      resolve(response.statusCode ?? 0);
    });
    socket.on("error", () => {});
    socket.once("open", () => reject(new Error("Anonymous link accepted")));
  });
  assert.equal(refused, 401);
  const before = Date.now();
  await assert.rejects(createServer(config));
  assert.ok(Date.now() - before >= 900);
});
