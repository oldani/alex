import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "./app.js";

test("the API starts without any routes", async () => {
  const app = buildApp();
  try {
    const response = await app.inject({ method: "GET", url: "/" });
    assert.equal(response.statusCode, 404);
  } finally {
    await app.close();
  }
});
