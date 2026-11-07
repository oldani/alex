import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import type { OAuthAuth } from "@earendil-works/pi-ai";
import { providerTestApp } from "../testing/provider-app.js";

async function until(check: () => boolean) {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await delay(5);
  }
  assert.fail("Login did not reach expected state");
}
test("OAuth prompt/answer, cancellation, signal race, URL filtering and one login per provider", async () => {
  const f = await providerTestApp();
  try {
    let promptController = new AbortController();
    let unsafe = false;
    const oauth: OAuthAuth = {
      name: "Fake subscription",
      isSubscription: true,
      async login(interaction, options) {
        assert.equal(options?.agentName, "alex");
        assert.match(options?.getDeviceId?.() ?? "", /^[0-9a-f-]{36}$/);
        interaction.notify({
          type: "auth_url",
          url: unsafe ? "http://bad.test" : "https://example.com/sign-in",
        });
        interaction.notify({
          type: "info",
          message: "Sign in",
          links: [
            { url: "javascript:alert(1)" },
            { url: "https://example.com" },
          ],
        });
        const value = await interaction.prompt({
          type: "manual_code",
          message: "Paste code",
          signal: promptController.signal,
        });
        assert.equal(value, "correct-code");
        return {
          type: "oauth",
          access: "access-secret",
          refresh: "refresh-secret",
          expires: Date.now() + 3600_000,
        };
      },
      refresh: async (credential) => credential,
      toAuth: async (credential) => ({ apiKey: credential.access }),
    };
    f.provider.auth.oauth = oauth;
    const id = await f.app.logins.start("fake");
    await until(() => {
      const state = f.app.logins.state(id);
      return state.status === "running" && !!state.prompt;
    });
    const state = f.app.logins.state(id);
    assert.equal(state.status, "running");
    if (state.status !== "running" || !state.prompt) assert.fail();
    const info = state.events.find((e) => e.type === "info");
    assert.deepEqual(info?.type === "info" ? info.links : [], [
      { url: "https://example.com" },
    ]);
    f.app.logins.answer(id, state.prompt.id, "correct-code");
    await until(() => f.app.logins.state(id).status === "done");
    assert.equal(
      (await f.app.providers.credentials.read("fake"))?.type,
      "oauth",
    );
    assert.ok(!JSON.stringify(f.app.logins.state(id)).includes("secret"));
    await f.app.providers.models.logout("fake");
    const cancelled = await f.app.logins.start("fake");
    await until(() => {
      const s = f.app.logins.state(cancelled);
      return s.status === "running" && !!s.prompt;
    });
    f.app.logins.cancel(cancelled);
    assert.equal(f.app.logins.state(cancelled).status, "cancelled");
    assert.equal(await f.app.providers.credentials.read("fake"), undefined);
    const raced = await f.app.logins.start("fake");
    await until(() => {
      const s = f.app.logins.state(raced);
      return s.status === "running" && !!s.prompt;
    });
    promptController.abort();
    const afterAbort = f.app.logins.state(raced);
    assert.ok(afterAbort.status !== "running" || !afterAbort.prompt);
    await until(() => f.app.logins.state(raced).status === "failed");
    promptController = new AbortController();
    const [first, second] = await Promise.all([
      f.app.logins.start("fake"),
      f.app.logins.start("fake"),
    ]);
    assert.equal(f.app.logins.state(first).status, "cancelled");
    f.app.logins.cancel(second);
    unsafe = true;
    const bad = await f.app.logins.start("fake");
    await until(() => f.app.logins.state(bad).status === "failed");
    assert.deepEqual(f.app.logins.state(bad), {
      status: "failed",
      message: "Unexpected login URL",
    });
  } finally {
    await f.cleanup();
  }
});
