import assert from "node:assert/strict";
import test from "node:test";
import { workerFixture } from "#support/workers.ts";
import { ctx } from "#support/chord.ts";
import { until } from "@alex/app/v1";
import { ConversationArtifacts } from "#plugins/artifacts/contract.ts";

const write = (args: object) =>
  `fauxAssistantMessage(fauxToolCall("artifact",${JSON.stringify(args)}),{stopReason:"toolUse"})`;

test("/artifact-frame serves an HTML version to the owner only, sandboxed", {
  timeout: 30000,
}, async (t) => {
  const f = await workerFixture({
    tokensPerSecond: 100000,
    responses: `[${write({ action: "write", title: "Page", kind: "html", content: "<!doctype html><html><head><title>P</title></head><body>hello</body></html>" })},${write({ action: "write", title: "Notes", kind: "md", content: "# Notes" })},fauxAssistantMessage("Done"),fauxAssistantMessage("Title")]`,
  });
  t.after(() => f.close());
  const { conversationId: id } = await f.create("Make a page");
  const artifacts = await f.client.get(
    ConversationArtifacts,
    { conversation: id },
    ctx,
  );
  await until(artifacts.artifacts, (list) => list.length === 2, ctx);
  const cookie = await f.server.access.newSession(3000, false, "Browser");
  async function request(path: string, headers: Record<string, string> = {}) {
    const response = await f.server.http.fetch(
      new Request(`http://localhost:3000${path}`, {
        headers: { Host: "localhost:3000", ...headers },
      }),
      {
        localAddress: "127.0.0.1",
        localPort: 3000,
        remoteAddress: "127.0.0.1",
      },
    );
    return {
      status: response.status,
      headers: response.headers,
      body: await response.text(),
    };
  }
  const url = (artifact: string, version = 1, conversation = id) =>
    `/artifact-frame?conversation=${conversation}&id=${artifact}&version=${version}`;
  const frame = {
    Cookie: cookie,
    "Sec-Fetch-Site": "same-origin",
    "Sec-Fetch-Dest": "iframe",
  };

  const page = await request(url("page"), frame);
  assert.equal(page.status, 200);
  assert.match(
    page.body,
    /^<!doctype html><html><head><script>.*alex-artifact.*<\/script><title>P<\/title>/s,
  );
  const csp = page.headers.get("content-security-policy") ?? "";
  assert.match(csp, /sandbox allow-scripts/);
  assert.match(csp, /frame-ancestors 'self'$/);
  assert.doesNotMatch(csp, / 'unsafe-eval'/);
  assert.equal(page.headers.get("cache-control"), "no-store");
  assert.equal(page.headers.get("cross-origin-resource-policy"), "same-origin");

  assert.equal((await request(url("page"))).status, 401);
  // Another site's frame or link gets no session.
  assert.equal(
    (await request(url("page"), { ...frame, "Sec-Fetch-Site": "cross-site" }))
      .status,
    401,
  );
  for (const path of [
    url("notes"),
    url("page", 2),
    url("Bad_Id"),
    url("page", 0),
    url("page", 1, "not-a-conversation"),
    url("page", 1, "00000000-0000-7000-8000-000000000000"),
  ])
    assert.equal((await request(path, frame)).status, 404, path);
  // The app's pages may frame it.
  const app = await request("/c/x", { Cookie: cookie });
  assert.match(
    app.headers.get("content-security-policy") ?? "",
    /frame-src 'self'/,
  );
});
