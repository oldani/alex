import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createServer } from "#src/server.ts";
import { temporaryHome, clientOf, ctx } from "#support/chord.ts";
import { Developer } from "#plugins/developer/contract.ts";
import { expectVariant } from "#src/app/v1/index.ts";

test("owners read the web build that pages should run", async (t) => {
  const temp = await temporaryHome();
  const dist = join(temp.home, "dist");
  await mkdir(dist, { recursive: true });
  await writeFile(
    join(dist, ".alex-build.json"),
    JSON.stringify({ id: "build-1", inputs: {}, files: [], previous: [] }),
  );
  const server = await createServer(
    {
      home: temp.home,
      host: "127.0.0.1",
      port: 3000,
      allowedHosts: [],
      webDist: dist,
    },
    { listen: false, lock: false, fetchModelCatalogs: false },
  );
  t.after(async () => {
    await server.close();
    await temp.close();
  });
  const { client } = await clientOf(server.host);
  t.after(() => client.close(ctx));
  const developer = expectVariant(
    await client.get(Developer, {}, ctx),
    "owner",
  );
  assert.equal(developer.webBuild.value, "build-1");
});
