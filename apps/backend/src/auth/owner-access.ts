// Adapted from pi/apps/p2/plugins/devices/owner-access.ts (MIT).
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { chmod, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { compile, map, num, obj, str } from "@earendil-works/pi-schema";
import type { HttpRequest } from "@earendil-works/chord/http";

export const TOKEN_LIFETIME = 10 * 60_000;
const COOKIE_LIFETIME = 30 * 24 * 60 * 60_000;
const SESSION_COOKIE = /^([a-f0-9]{32})\.(\d+)\.([a-f0-9]{64})$/;
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export const ownerCookieName = (port: number) => `alex_owner_${port}`;
export const localOwnerProof = (key: string, port: number, challenge: string) =>
  createHmac("sha256", key)
    .update(`alex-owner-mint:${port}:${challenge}`)
    .digest("hex");
export type OwnerSession = { id: string; expires: number };
export const deviceSchema = obj({
  label: str(),
  created: num(),
  lastUsed: num(),
});
type Device = { label: string; created: number; lastUsed: number };
const devicesCheck = compile(map(deviceSchema));
const revokedCheck = compile(map(num()));

export async function privateWrite(path: string, content: string) {
  const temporary = `${path}.${randomBytes(8).toString("hex")}.tmp`;
  try {
    await writeFile(temporary, content, { mode: 0o600, flag: "wx" });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}
async function readOptional(path: string) {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT"
    )
      return undefined;
    throw error;
  }
}

/** The base-code authority. Plugins borrow it; they never own signing keys or HTTP authentication. */
export class OwnerAccess {
  private invitations = new Map<string, number>();
  private challenges = new Map<string, number>();
  private listeners = new Set<() => void>();
  private operations: Promise<void> = Promise.resolve();
  private constructor(
    private home: string,
    private key: string,
    private revoked: Record<string, number>,
    private devices: Record<string, Device>,
    private now: () => number,
  ) {}
  static async open(home: string, now = () => Date.now()) {
    let key = await readOptional(join(home, "owner-key"));
    if (key === undefined) {
      key = randomBytes(32).toString("hex");
      await privateWrite(join(home, "owner-key"), key);
    }
    key = key.trim();
    if (!/^[a-f0-9]{64}$/.test(key)) throw new Error("Invalid owner key");
    await chmod(join(home, "owner-key"), 0o600);
    const revoked: unknown = JSON.parse(
      (await readOptional(join(home, "owner-revoked.json"))) ?? "{}",
    );
    const devices: unknown = JSON.parse(
      (await readOptional(join(home, "devices.json"))) ?? "{}",
    );
    if (!revokedCheck.check(revoked) || !devicesCheck.check(devices))
      throw new Error("Invalid owner device files");
    const access = new OwnerAccess(home, key, revoked, devices, now);
    await access.persist();
    return access;
  }
  private enqueue(task: () => Promise<void>) {
    const next = this.operations.then(task);
    this.operations = next.catch(() => {});
    return next;
  }
  private async persist() {
    await privateWrite(
      join(this.home, "owner-revoked.json"),
      JSON.stringify(this.revoked),
    );
    await privateWrite(
      join(this.home, "devices.json"),
      JSON.stringify(this.devices),
    );
    for (const listener of this.listeners) listener();
  }
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  list() {
    return Object.entries(this.devices).map(([id, device]) => ({
      id,
      ...device,
    }));
  }
  private issue(pending: Map<string, number>, lifetime: number) {
    for (const [id, expires] of pending)
      if (expires <= this.now()) pending.delete(id);
    if (pending.size >= 32) pending.delete(pending.keys().next().value ?? "");
    const token = randomBytes(32).toString("hex");
    pending.set(hash(token), this.now() + lifetime);
    return token;
  }
  issueToken() {
    return this.issue(this.invitations, TOKEN_LIFETIME);
  }
  claim(token: string) {
    return this.redeem(this.invitations, token.trim());
  }
  private redeem(pending: Map<string, number>, token: string) {
    const key = hash(token);
    const expires = pending.get(key);
    pending.delete(key);
    return expires !== undefined && expires > this.now();
  }
  issueChallenge() {
    return this.issue(this.challenges, 60_000);
  }
  proveLocal(challenge: string, proof: string, port: number) {
    if (
      !/^[a-f0-9]{64}$/.test(proof) ||
      !this.redeem(this.challenges, challenge)
    )
      return false;
    return timingSafeEqual(
      Buffer.from(proof, "hex"),
      Buffer.from(localOwnerProof(this.key, port, challenge), "hex"),
    );
  }
  private signature(port: number, payload: string) {
    return createHmac("sha256", this.key)
      .update(`${port}:${payload}`)
      .digest("hex");
  }
  cookie(port: number, secure: boolean, id: string) {
    const payload = `${id}.${this.now() + COOKIE_LIFETIME}`;
    return `${ownerCookieName(port)}=${payload}.${this.signature(port, payload)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${secure ? "; Secure" : ""}`;
  }
  async newSession(port: number, secure: boolean, label: string) {
    const id = randomBytes(16).toString("hex");
    await this.enqueue(async () => {
      this.devices[id] = { label, created: this.now(), lastUsed: this.now() };
      await this.persist();
    });
    return this.cookie(port, secure, id);
  }
  clearCookie(port: number, secure: boolean) {
    return `${ownerCookieName(port)}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure ? "; Secure" : ""}`;
  }
  session(
    request: Pick<HttpRequest, "headers">,
    port: number,
  ): OwnerSession | undefined {
    const value = request.headers
      .get("cookie")
      ?.split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith(`${ownerCookieName(port)}=`))
      ?.slice(ownerCookieName(port).length + 1);
    const match = value && SESSION_COOKIE.exec(value);
    if (!match) return undefined;
    const [, id, expiry, signature] = match;
    if (!id || !expiry || !signature) return undefined;
    const expires = Number(expiry);
    if (
      !Number.isSafeInteger(expires) ||
      expires <= this.now() ||
      expires > this.now() + COOKIE_LIFETIME ||
      (this.revoked[id] ?? 0) > this.now() ||
      !Object.hasOwn(this.devices, id)
    )
      return undefined;
    if (
      !timingSafeEqual(
        Buffer.from(signature, "hex"),
        Buffer.from(this.signature(port, `${id}.${expiry}`), "hex"),
      )
    )
      return undefined;
    return { id, expires };
  }
  /** Authentication waits for the queued update so a pending write cannot resurrect a revoked device. */
  async used(id: string) {
    await this.enqueue(async () => {
      const device = this.devices[id];
      if (!device || this.now() - device.lastUsed < 60_000) return;
      device.lastUsed = this.now();
      await this.persist();
    });
  }
  renew(session: OwnerSession, port: number, secure: boolean) {
    return session.expires - COOKIE_LIFETIME < this.now() - 24 * 60 * 60_000
      ? this.cookie(port, secure, session.id)
      : undefined;
  }
  rename(id: string, label: string) {
    return this.enqueue(async () => {
      const device = this.devices[id];
      if (!device) throw new Error("Device not found");
      device.label = label;
      await this.persist();
    });
  }
  signOut(id: string) {
    return this.enqueue(async () => {
      this.revoked = Object.fromEntries(
        Object.entries(this.revoked).filter(
          ([, expires]) => expires > this.now(),
        ),
      );
      // A cookie may have been renewed since the last device file write.
      this.revoked[id] = this.now() + COOKIE_LIFETIME;
      delete this.devices[id];
      await this.persist();
    });
  }
  signOutAll() {
    return this.enqueue(async () => {
      const key = randomBytes(32).toString("hex");
      await privateWrite(join(this.home, "owner-key"), key);
      this.key = key;
      this.invitations.clear();
      this.challenges.clear();
      this.revoked = {};
      this.devices = {};
      await this.persist();
    });
  }
  async close() {
    this.invitations.clear();
    this.challenges.clear();
    await this.operations;
    this.listeners.clear();
  }
}
export function deviceLabel(agent: string) {
  const browser = /Edg\//.test(agent)
    ? "Edge"
    : /Firefox\//.test(agent)
      ? "Firefox"
      : /Chrome\//.test(agent)
        ? "Chrome"
        : /Safari\//.test(agent)
          ? "Safari"
          : "Browser";
  const os = /iPhone/.test(agent)
    ? "iPhone"
    : /iPad/.test(agent)
      ? "iPad"
      : /Android/.test(agent)
        ? "Android"
        : /Windows/.test(agent)
          ? "Windows"
          : /Mac/.test(agent)
            ? "Mac"
            : /Linux/.test(agent)
              ? "Linux"
              : "device";
  return `${browser} on ${os}`;
}
