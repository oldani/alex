// Adapted from pi/apps/p2/src/runtime/local-owner.ts and owner-link.ts (MIT).
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { compile, obj, str } from "@earendil-works/pi-schema";
import { readConfig, localOrigin } from "../src/config.ts";
import { localOwnerProof } from "../src/auth/owner-access.ts";
const config = readConfig(process.env);
const local = new URL(localOrigin(config));
const origin = new URL(process.argv[2] ?? config.publicUrl ?? local.origin);
if (
  !["http:", "https:"].includes(origin.protocol) ||
  origin.username ||
  origin.password ||
  origin.pathname !== "/" ||
  origin.search ||
  origin.hash ||
  (origin.protocol !== "https:" &&
    !["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname))
)
  throw new Error("Use an HTTPS origin (HTTP only on loopback)");
async function post(path: string, body: object) {
  const response = await fetch(new URL(path, local), {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: local.origin },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok)
    throw new Error(`Cannot mint owner link (${response.status})`);
  return response.json() as Promise<unknown>;
}
const challenge = await post("/owner/mint/challenge", {});
const check = compile(obj({ challenge: str() }));
if (!check.check(challenge)) throw new Error("Invalid challenge");
const key = (await readFile(join(config.home, "owner-key"), "utf8")).trim();
const minted = await post("/owner/mint", {
  challenge: challenge.challenge,
  proof: localOwnerProof(key, config.port, challenge.challenge),
});
const token = compile(obj({ token: str() }));
if (!token.check(minted)) throw new Error("Invalid invitation");
process.stdout.write(`${origin.origin}/owner#${minted.token}\n`);
