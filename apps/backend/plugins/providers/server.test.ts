// OAuth fixture adapted from pi/apps/p2/test/p2/login.test.ts (MIT).
import assert from "node:assert/strict";
import test from "node:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  fauxProvider,
  fauxAssistantMessage,
} from "@earendil-works/pi-ai/providers/faux";
import type { Provider } from "@earendil-works/pi-ai/models";
import { withAbortSignal } from "@earendil-works/chord/context";
import { until } from "@alex/app/v1";
import { SERVER_PACKAGES } from "../../src/hosts/host-packages.ts";
import { pluginFixture, clientOf, ctx } from "../../src/testing/chord.ts";
import { Providers, Login } from "./contract.ts";

test("providers plugin: faux API key, file reload, safe OAuth flow, stale answer refusal, cancellation and logout", async (t) => {
  const faux = fauxProvider({ tokensPerSecond: 100000 });
  faux.setResponses([fauxAssistantMessage("ok")]);
  let unsafe = false;
  let promptSignal = new AbortController();
  const provider: Provider = {
    ...faux.provider,
    auth: {
      apiKey: {
        name: "Fixture key",
        login: async () => ({ type: "api_key", key: "fixture" }),
        resolve: async ({ credential }) =>
          credential?.key
            ? { auth: { apiKey: credential.key }, source: "stored credential" }
            : undefined,
      },
      oauth: {
        name: "Fixture OAuth",
        isSubscription: true,
        login: async (interaction) => {
          interaction.notify({
            type: "auth_url",
            url: unsafe ? "http://bad.test" : "https://example.test/login",
          });
          interaction.notify({
            type: "info",
            message: "Sign in",
            links: [
              { url: "javascript:alert(1)" },
              { url: "https://example.test/info" },
            ],
          });
          await interaction.prompt({
            type: "select",
            message: "Choose account",
            options: [{ id: "account", label: "Fixture account" }],
          });
          interaction.notify({
            type: "device_code",
            userCode: "CODE-1",
            verificationUri: "https://example.test/v",
          });
          const answer = await interaction.prompt({
            type: "manual_code",
            message: "Paste code",
            signal: promptSignal.signal,
          });
          assert.equal(answer, "correct-code");
          return {
            type: "oauth",
            access: "private-access",
            refresh: "private-refresh",
            expires: Date.now() + 3600000,
          };
        },
        refresh: async (credential) => credential,
        toAuth: async (credential) => ({ apiKey: credential.access }),
      },
    },
  };
  const modules = {
    ...SERVER_PACKAGES,
    "@earendil-works/pi-ai/providers/anthropic": {
      ...SERVER_PACKAGES["@earendil-works/pi-ai/providers/anthropic"],
      anthropicProvider: () => provider,
    },
    "@earendil-works/pi-ai/providers/openai": {
      ...SERVER_PACKAGES["@earendil-works/pi-ai/providers/openai"],
      openaiProvider: () => provider,
    },
  };
  const f = await pluginFixture("providers", { modules });
  t.after(() => f.cleanup());
  const a = await clientOf(f.host);
  t.after(() => a.client.close(ctx));
  const providers = await a.client.get(Providers, {}, ctx);
  assert.equal(providers.statuses.value[0]?.active, undefined);
  await providers.setApiKey({ provider: "faux", key: "literal-secret" }, ctx);
  assert.equal(providers.statuses.value[0]?.stored, "api_key");
  assert.ok(providers.models.value.length);
  assert.ok(!JSON.stringify(providers.statuses.value).includes("secret"));
  const good = await readFile(join(f.home, "auth.json"), "utf8");
  await writeFile(join(f.home, "auth.json"), "bad JSON");
  await until(
    providers.error,
    (error) => error.length > 0,
    withAbortSignal(AbortSignal.timeout(4000), ctx),
  );
  assert.equal(providers.statuses.value[0]?.stored, "api_key");
  await writeFile(join(f.home, "auth.json"), good);
  await until(
    providers.error,
    (error) => error === "",
    withAbortSignal(AbortSignal.timeout(4000), ctx),
  );
  await providers.logout({ provider: "faux" }, ctx);
  assert.equal(providers.statuses.value[0]?.stored, undefined);
  async function start() {
    const { id } = await providers.startLogin({ provider: "faux" }, ctx);
    return a.client.get(Login, { id }, ctx);
  }
  const login = await start();
  let value = await until(
    login.value,
    (s) => s.status === "running" && s.prompt?.type === "select",
    withAbortSignal(AbortSignal.timeout(4000), ctx),
  );
  assert.ok(value.status === "running" && value.prompt);
  const select = value.prompt;
  const info = value.events.find((e) => e.type === "info");
  assert.deepEqual(info?.type === "info" ? info.links : [], [
    { url: "https://example.test/info" },
  ]);
  await assert.rejects(
    login.answer({ step: select.id, value: "bad-option" }, ctx),
    /Choose/,
  );
  await login.answer({ step: select.id, value: "account" }, ctx);
  assert.notEqual(
    login.value.value.status === "running"
      ? login.value.value.prompt?.id
      : undefined,
    select.id,
  );
  await assert.rejects(
    login.answer({ step: select.id, value: "account" }, ctx),
    /ended/,
  );
  value = await until(
    login.value,
    (s) => s.status === "running" && s.prompt?.type === "manual_code",
    withAbortSignal(AbortSignal.timeout(4000), ctx),
  );
  assert.ok(value.status === "running" && value.prompt);
  await login.answer({ step: value.prompt.id, value: "correct-code" }, ctx);
  await until(
    login.value,
    (s) => s.status === "done",
    withAbortSignal(AbortSignal.timeout(4000), ctx),
  );
  assert.equal(providers.statuses.value[0]?.stored, "oauth");
  assert.ok(!JSON.stringify(login.value.value).includes("private"));
  const first = await start();
  const second = await start();
  await until(
    first.value,
    (s) => s.status === "cancelled",
    withAbortSignal(AbortSignal.timeout(4000), ctx),
  );
  await second.cancel(ctx);
  assert.equal(second.value.value.status, "cancelled");
  const raced = await start();
  await until(
    raced.value,
    (s) => s.status === "running" && !!s.prompt,
    withAbortSignal(AbortSignal.timeout(4000), ctx),
  );
  promptSignal.abort();
  await raced.cancel(ctx);
  promptSignal = new AbortController();
  unsafe = true;
  const bad = await start();
  await until(
    bad.value,
    (s) => s.status === "failed",
    withAbortSignal(AbortSignal.timeout(4000), ctx),
  );
  await providers.logout({ provider: "faux" }, ctx);
  assert.deepEqual(
    JSON.parse(await readFile(join(f.home, "auth.json"), "utf8")),
    {},
  );
  assert.deepEqual(f.unserved(), []);
  assert.deepEqual(f.errors, []);
});
