import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import type {
  LoginState,
  ProvidersSnapshot,
  ServerMessage,
} from "@alex/protocol";
import { providerTestApp } from "../testing/provider-app.js";
const headers = { origin: "http://localhost", host: "localhost" };
async function until(check: () => boolean) {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await delay(5);
  }
  assert.fail("Expected socket update");
}
test("HTTP login answers and refresh failures reach every providers subscriber without secrets", {
  timeout: 5000,
}, async () => {
  const f = await providerTestApp();
  try {
    f.provider.auth.oauth = {
      name: "Fake subscription",
      async login(i) {
        i.notify({ type: "auth_url", url: "https://example.com/login" });
        await i.prompt({
          type: "manual_code",
          message: "Paste code",
          signal: i.signal,
        });
        return {
          type: "oauth",
          access: "access-secret",
          refresh: "refresh-secret",
          expires: 0,
        };
      },
      async refresh() {
        throw new Error("provider leaked access-secret and refresh-secret");
      },
      toAuth: async (c) => ({ apiKey: c.access }),
    };
    const first = await f.app.injectWS("/api/socket", { headers });
    const second = await f.app.injectWS("/api/socket", { headers });
    const messages: ServerMessage[] = [];
    const snapshots: ProvidersSnapshot[] = [];
    const states: LoginState[] = [];
    first.on("message", (data) => {
      const m: ServerMessage = JSON.parse(data.toString());
      messages.push(m);
      if (m.t === "value" && m.id === "providers")
        snapshots.push(m.value as ProvidersSnapshot);
      if (m.t === "value" && m.id === "login")
        states.push(m.value as LoginState);
    });
    const other: ServerMessage[] = [];
    second.on("message", (data) => other.push(JSON.parse(data.toString())));
    for (const ws of [first, second])
      ws.send(
        JSON.stringify({
          t: "sub",
          id: "providers",
          topic: { kind: "providers" },
        }),
      );
    await until(() => snapshots.length === 1 && other.length === 1);
    const started = await f.app.inject({
      method: "POST",
      url: "/api/providers/fake/login",
      headers,
    });
    assert.equal(started.statusCode, 200);
    const { loginId } = started.json<{ loginId: string }>();
    first.send(
      JSON.stringify({
        t: "sub",
        id: "login",
        topic: { kind: "login", loginId },
      }),
    );
    await until(() => states.some((s) => s.status === "running" && !!s.prompt));
    const running = states.find((s) => s.status === "running" && !!s.prompt);
    assert.ok(running?.status === "running" && running.prompt);
    const stale = await f.app.inject({
      method: "POST",
      url: `/api/logins/${loginId}/answer`,
      headers,
      payload: { promptId: "stale", value: "secret-code" },
    });
    assert.equal(stale.statusCode, 404);
    const answered = await f.app.inject({
      method: "POST",
      url: `/api/logins/${loginId}/answer`,
      headers,
      payload: { promptId: running.prompt.id, value: "secret-code" },
    });
    assert.equal(answered.statusCode, 204);
    await until(
      () =>
        states.some((s) => s.status === "done") &&
        snapshots.some((s) => s.providers[0]?.stored === "oauth") &&
        other.length > 1,
    );
    await assert.rejects(f.app.providers.models.getAuth("fake"));
    await until(() =>
      snapshots.some((s) => s.providers[0]?.error?.code === "oauth"),
    );
    const output = JSON.stringify({ messages, other, logs: f.logs() });
    for (const secret of ["access-secret", "refresh-secret", "secret-code"])
      assert.ok(!output.includes(secret));
    first.close();
    second.close();
  } finally {
    await f.cleanup();
  }
});
