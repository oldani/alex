import assert from "node:assert/strict";
import test from "node:test";
import { defineFacet, serveKeyed } from "@alex/app/v1";
import { OwnerAccesses } from "@alex/app/v1/server";
import { OwnerAccess } from "../../src/auth/owner-access.ts";
import {
  temporaryHome,
  pluginFixture,
  clientOf,
  ctx,
} from "../../src/testing/chord.ts";
import { Devices } from "./contract.ts";
test("devices plugin: links, rename, revoke one device and rotate all sessions", async (t) => {
  const temp = await temporaryHome();
  t.after(() => temp.close());
  const access = await OwnerAccess.open(temp.home);
  t.after(() => access.close());
  const cookie = await access.newSession(3000, false, "Browser");
  const session = access.session({ headers: new Headers({ cookie }) }, 3000);
  assert.ok(session);
  const revoked: unknown[] = [];
  const stub = defineFacet((host, self) => {
    serveKeyed(host, OwnerAccesses);
    self.contribute(OwnerAccesses, {
      owner: {
        access,
        revoke: (r) => {
          revoked.push(r);
        },
      },
    });
  });
  const f = await pluginFixture("devices", {
    stubs: [{ name: "@alex/access", facet: stub }],
  });
  t.after(() => f.cleanup());
  const a = await clientOf(f.host, session.id);
  t.after(() => a.client.close(ctx));
  const devices = await a.client.get(Devices, {}, ctx);
  assert.equal(devices.current.value, session.id);
  assert.equal(devices.localOnly.value, true);
  await devices.rename({ id: session.id, label: "My laptop" }, ctx);
  assert.equal(devices.devices.value[0]?.label, "My laptop");
  await assert.rejects(
    devices.addLink({ origin: "http://evil.test" }, ctx),
    /Invalid device link origin/,
  );
  const link = await devices.addLink({ origin: "http://localhost:3000" }, ctx);
  assert.equal(new URL(link.url).origin, "http://localhost:3000");
  assert.ok(access.claim(new URL(link.url).hash.slice(1)));
  assert.ok(link.expires > Date.now());
  await devices.signOut({ id: session.id }, ctx);
  assert.equal(devices.devices.value.length, 0);
  assert.deepEqual(revoked, [{ device: session.id }]);
  assert.equal(
    access.session({ headers: new Headers({ cookie }) }, 3000),
    undefined,
  );
  await access.newSession(3000, false, "Another");
  await devices.signOutAll(ctx);
  assert.deepEqual(revoked.at(-1), { owners: true });
  assert.deepEqual(f.unserved(), []);
  assert.deepEqual(f.errors, []);
});
