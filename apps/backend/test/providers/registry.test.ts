import assert from "node:assert/strict";
import test from "node:test";
import { PROVIDERS } from "../../plugins/providers/registry.ts";

test("every offered provider exists and has chat models", () => {
  assert.equal(PROVIDERS.length, 9);
  for (const provider of PROVIDERS)
    assert.ok(provider.getModels().length, provider.id);
});
