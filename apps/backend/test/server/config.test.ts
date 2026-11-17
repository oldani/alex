import assert from "node:assert/strict";
import test from "node:test";
import { readConfig, linkOrigin } from "#src/config.ts";
test("config admits only loopback listening and explicit HTTPS public origins/hosts", () => {
  assert.equal(readConfig({}).host, "127.0.0.1");
  assert.deepEqual(
    readConfig({
      ALEX_PUBLIC_URL: "https://alex.example.test/",
      ALEX_ALLOWED_HOSTS: "alias.test:8443,alias.test:443",
    }).allowedHosts,
    ["alias.test:8443", "alias.test:443", "alex.example.test"],
  );
  assert.equal(readConfig({ HOST: "::1" }).host, "::1");
  for (const HOST of ["0.0.0.0", "::", "example.test"])
    assert.throws(() => readConfig({ HOST }));
  for (const PORT of ["0", "65536", "NaN"])
    assert.throws(() => readConfig({ PORT }));
  for (const ALEX_PUBLIC_URL of [
    "http://example.test",
    "https://example.test/path",
    "https://user:secret@example.test",
    "https://example.test/?query=1",
    "https://example.test/#token",
  ])
    assert.throws(() => readConfig({ ALEX_PUBLIC_URL }));
  for (const ALEX_ALLOWED_HOSTS of [
    "https://example.test",
    "example.test/path",
    "user@example.test",
    "example.test:99999",
  ])
    assert.throws(() => readConfig({ ALEX_ALLOWED_HOSTS }));
});
test("model catalogs come from pi.dev unless configured or off", () => {
  assert.equal(readConfig({}).modelCatalogUrl, "https://pi.dev");
  assert.equal(
    readConfig({ ALEX_MODEL_CATALOG_URL: "http://127.0.0.1:9000/" })
      .modelCatalogUrl,
    "http://127.0.0.1:9000",
  );
  assert.equal(
    readConfig({ ALEX_MODEL_CATALOG_URL: "off" }).modelCatalogUrl,
    null,
  );
  assert.throws(() => readConfig({ ALEX_MODEL_CATALOG_URL: "ftp://x.test" }));
});
test("owner links point only at HTTPS origins, or HTTP on loopback", () => {
  assert.equal(
    linkOrigin("https://alex.example.test/"),
    "https://alex.example.test",
  );
  assert.equal(linkOrigin("http://localhost:5173"), "http://localhost:5173");
  assert.equal(linkOrigin("http://[::1]:3000"), "http://[::1]:3000");
  for (const refused of [
    "http://alex.example.test",
    "https://user@alex.example.test",
    "https://alex.example.test/path",
    "https://alex.example.test/?q",
    "ftp://localhost",
    "not a url",
  ])
    assert.equal(linkOrigin(refused), undefined, refused);
});
