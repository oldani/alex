import assert from "node:assert/strict";
import test from "node:test";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  OwnerAccess,
  localOwnerProof,
  TOKEN_LIFETIME,
} from "./owner-access.ts";
import { temporaryHome } from "../testing/chord.ts";
const request = (cookie: string) => ({ headers: new Headers({ cookie }) });
test("owner invitations are one-use, expire, and are bounded; cookies are signed, private and port-bound", async (t) => {
  const temp = await temporaryHome();
  t.after(() => temp.close());
  let now = 1000000;
  const access = await OwnerAccess.open(temp.home, () => now);
  t.after(() => access.close());
  let { token, expires } = access.issueToken();
  assert.equal(expires, now + TOKEN_LIFETIME);
  assert.ok(access.claim(token));
  assert.ok(!access.claim(token));
  ({ token } = access.issueToken());
  now += TOKEN_LIFETIME;
  assert.ok(!access.claim(token));
  ({ token } = access.issueToken());
  for (let i = 0; i < 32; i++) access.issueToken();
  assert.ok(!access.claim(token));
  const cookie = await access.newSession(3000, true, "Safari on iPhone");
  assert.match(
    cookie,
    /HttpOnly; SameSite=Lax; Path=\/; Max-Age=2592000; Secure/,
  );
  const session = access.session(request(cookie), 3000);
  assert.ok(session);
  assert.equal(access.session(request(cookie), 3001), undefined);
  assert.equal(
    access.session(request(cookie.replace(/=./, "=z")), 3000),
    undefined,
  );
  assert.equal(
    access.session(
      request(cookie.replace(/(\.)([a-f0-9]{64});/, `$1${"0".repeat(64)};`)),
      3000,
    ),
    undefined,
  );
  now += 86400001;
  assert.ok(access.renew(session, 3000, true));
  await access.used(session.id);
  const used = (await stat(join(temp.home, "devices.json"))).mtimeMs;
  await access.used(session.id);
  assert.equal((await stat(join(temp.home, "devices.json"))).mtimeMs, used);
  // A usage write queued before a sign-out cannot bring the device back.
  now += 60_000;
  const pending = access.used(session.id);
  await access.signOut(session.id);
  await pending;
  assert.equal(access.session(request(cookie), 3000), undefined);
  assert.deepEqual(access.list(), []);
  await access.close();
  const reopened = await OwnerAccess.open(temp.home, () => now);
  t.after(() => reopened.close());
  assert.equal(reopened.session(request(cookie), 3000), undefined);
  const second = await reopened.newSession(3000, false, "Laptop");
  now += 31 * 86400000;
  assert.equal(reopened.session(request(second), 3000), undefined);
  for (const file of ["owner-key", "owner-revoked.json", "devices.json"])
    assert.equal((await stat(join(temp.home, file))).mode & 0o777, 0o600);
});
test("local mint challenges cannot be reused or replayed on another port; key rotation invalidates all sessions and invitations", async (t) => {
  const temp = await temporaryHome();
  t.after(() => temp.close());
  const access = await OwnerAccess.open(temp.home);
  t.after(() => access.close());
  const key = (await readFile(join(temp.home, "owner-key"), "utf8")).trim();
  let challenge = access.issueChallenge();
  let proof = localOwnerProof(key, 3000, challenge);
  assert.ok(access.proveLocal(challenge, proof, 3000));
  assert.ok(!access.proveLocal(challenge, proof, 3000));
  challenge = access.issueChallenge();
  proof = localOwnerProof(key, 3000, challenge);
  assert.ok(!access.proveLocal(challenge, proof, 3001));
  const a = await access.newSession(3000, false, "A");
  const b = await access.newSession(3000, false, "B");
  const { token } = access.issueToken();
  await access.signOutAll();
  assert.equal(access.session(request(a), 3000), undefined);
  assert.equal(access.session(request(b), 3000), undefined);
  assert.ok(!access.claim(token));
  assert.notEqual(await readFile(join(temp.home, "owner-key"), "utf8"), key);
});
