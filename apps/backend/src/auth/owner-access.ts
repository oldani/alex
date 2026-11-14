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
import { domainError } from "#src/app/v1/index.ts";

export const TOKEN_LIFETIME = 10 * 60_000;
const CHALLENGE_LIFETIME = 60_000;
const COOKIE_LIFETIME = 30 * 24 * 60 * 60_000;
const RENEW_AFTER = 24 * 60 * 60_000;
const USAGE_WRITE_INTERVAL = 60_000;
const MAX_PENDING = 32;
const SESSION_COOKIE = /^([a-f0-9]{32})\.(\d+)\.([a-f0-9]{64})$/;
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const ownerCookieName = (port: number) => `alex_owner_${port}`;
export const localOwnerProof = (key: string, port: number, challenge: string) =>
  createHmac("sha256", key)
    .update(`alex-owner-mint:${port}:${challenge}`)
    .digest("hex");
type OwnerSession = { id: string; expires: number };
type Device = { label: string; created: number; lastUsed: number };
const devicesCheck = compile(
  map(obj({ label: str(), created: num(), lastUsed: num() })),
);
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
    if (pending.size >= MAX_PENDING)
      pending.delete(pending.keys().next().value ?? "");
    const token = randomBytes(32).toString("hex");
    const expires = this.now() + lifetime;
    pending.set(hash(token), expires);
    return { token, expires };
  }
  /** A one-time owner invitation and when it expires. */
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
    return this.issue(this.challenges, CHALLENGE_LIFETIME).token;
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
    return `${ownerCookieName(port)}=${payload}.${this.signature(port, payload)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${COOKIE_LIFETIME / 1000}${secure ? "; Secure" : ""}`;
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
  /**
   * Records that a session was used, at most once a minute. Authentication doesn't wait for the write: the device is
   * read again inside the queued write, so a write queued before a sign-out can't bring the device back.
   */
  used(id: string) {
    const device = this.devices[id];
    if (!device || this.now() - device.lastUsed < USAGE_WRITE_INTERVAL)
      return Promise.resolve();
    device.lastUsed = this.now();
    return this.enqueue(async () => {
      if (this.devices[id]) await this.persist();
    }).catch((error: unknown) => console.error("owner devices", error));
  }
  renew(session: OwnerSession, port: number, secure: boolean) {
    return session.expires - COOKIE_LIFETIME < this.now() - RENEW_AFTER
      ? this.cookie(port, secure, session.id)
      : undefined;
  }
  rename(id: string, label: string) {
    return this.enqueue(async () => {
      const device = this.devices[id];
      if (!device) throw domainError("device_not_found", "Device not found");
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
// First match wins: Edge and Chrome also claim Safari, Android claims Linux.
const BROWSERS: [RegExp, string][] = [
  [/Edg\//, "Edge"],
  [/Firefox\//, "Firefox"],
  [/Chrome\//, "Chrome"],
  [/Safari\//, "Safari"],
];
const SYSTEMS: [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Windows/, "Windows"],
  [/Mac/, "Mac"],
  [/Linux/, "Linux"],
];
const first = (agent: string, table: [RegExp, string][], fallback: string) =>
  table.find(([pattern]) => pattern.test(agent))?.[1] ?? fallback;
export function deviceLabel(agent: string) {
  return `${first(agent, BROWSERS, "Browser")} on ${first(agent, SYSTEMS, "device")}`;
}
