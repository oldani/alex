import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { testApp } from "./testing/test-app.js";

test("health, Host and Origin guards cover HTTP and WebSocket upgrades", async (t) => {
  const { app, cleanup } = await testApp();
  t.after(cleanup);
  const health = await app.inject({ url: "/api/health" });
  assert.deepEqual(health.json(), { ok: true, version: "0.0.0" });
  for (const host of [
    "evil.example",
    "localhost@evil.example",
    "localhost/path",
  ]) {
    const result = await app.inject({ url: "/api/health", headers: { host } });
    assert.equal(result.statusCode, 403);
    assert.equal(result.json().error.code, "forbidden_host");
  }
  for (const origin of [
    undefined,
    "https://evil.example",
    "null",
    "not a URL",
  ]) {
    const headers = origin ? { origin } : {};
    const result = await app.inject({
      method: "POST",
      url: "/api/nope",
      headers,
    });
    assert.equal(result.statusCode, 403);
    assert.equal(result.json().error.code, "forbidden_origin");
    await assert.rejects(
      app.injectWS("/api/socket", {
        headers: { host: "localhost", ...headers },
      }),
      /403/,
    );
  }
  const headers = {
    host: "MY-PC.tail1234.ts.net:443",
    origin: "https://my-pc.tail1234.ts.net",
  };
  assert.equal(
    (await app.inject({ method: "POST", url: "/api/nope", headers }))
      .statusCode,
    404,
  );
  const ws = await app.injectWS("/api/socket", { headers });
  const received = new Promise<string>((resolve) =>
    ws.once("message", (data) => resolve(data.toString())),
  );
  ws.send("invalid");
  assert.equal(JSON.parse(await received).error.code, "bad_request");
  const pong = new Promise<string>((resolve) =>
    ws.once("message", (data) => resolve(data.toString())),
  );
  ws.send(JSON.stringify({ t: "ping" }));
  assert.deepEqual(JSON.parse(await pong), { t: "pong" });
  ws.terminate();
});

test("serves SPA, cache policy, and JSON API 404 without an API fallback", async (t) => {
  const fixture = await testApp();
  t.after(fixture.cleanup);
  const webDist = join(fixture.home, "web");
  await mkdir(join(webDist, "assets"), { recursive: true });
  await writeFile(join(webDist, "index.html"), "<h1>Alex</h1>");
  await writeFile(join(webDist, "assets/app-12345678.js"), "export {}");
  await writeFile(join(webDist, "sw.js"), "// worker");
  await writeFile(join(webDist, "apple-touch-icon-180x180.png"), "png");
  const other = await testApp({ home: join(fixture.home, "other"), webDist });
  t.after(other.cleanup);
  const route = await other.app.inject({ url: "/c/123" });
  assert.equal(route.statusCode, 200);
  assert.equal(route.body, "<h1>Alex</h1>");
  assert.equal(route.headers["cache-control"], "no-cache");
  const asset = await other.app.inject({ url: "/assets/app-12345678.js" });
  assert.equal(
    asset.headers["cache-control"],
    "public, max-age=31536000, immutable",
  );
  for (const url of ["/sw.js", "/apple-touch-icon-180x180.png"]) {
    const response = await other.app.inject({ url });
    assert.equal(response.headers["cache-control"], "no-cache", url);
  }
  // A stale hashed asset after a deploy is a 404, never the HTML app.
  for (const url of ["/assets/app-old12345.js", "/missing.png"]) {
    const response = await other.app.inject({ url });
    assert.equal(response.statusCode, 404, url);
    assert.equal(response.json().error.code, "not_found");
  }
  assert.equal((await other.app.inject({ url: "/api?x=1" })).statusCode, 404);
  const missing = await other.app.inject({ url: "/api/nope" });
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.json().error.code, "not_found");
  assert.equal(
    (await other.app.inject({ url: "/", headers: { host: "evil.example" } }))
      .statusCode,
    403,
  );
});
