import {
  local,
  str,
  num,
  int,
  arr,
  nullable,
  keyedRegistry,
  bool,
  forbidden,
} from "./index.ts";
import type { OwnerAccess as Access } from "#src/auth/owner-access.ts";
import type { Revocation } from "#src/hosts/identities.ts";
import type { Context } from "@earendil-works/chord/context";
export type { WorkerInit } from "./worker.ts";
export const ConversationWorkers = keyedRegistry<
  import("#src/hosts/conversation-workers.ts").ConversationWorkers
>("alex.conversation-workers");
/** The coordinator that applies changes to Alex's own code. */
export const Updates =
  keyedRegistry<import("#src/hosts/updates.ts").Updates>("alex.updates");
export { Http, Authenticators } from "@earendil-works/chord/http";
export { linkOrigin } from "#src/config.ts";
export { ProjectData } from "#plugins/projects/contract.ts";

/** Chord HTTP supplies the generic principal; narrow it at this boundary. */
export function requireHttpOwner(ctx: { principal?: unknown }) {
  const principal = ctx.principal;
  if (
    !principal ||
    typeof principal !== "object" ||
    !("kind" in principal) ||
    principal.kind !== "owner" ||
    !("device" in principal) ||
    typeof principal.device !== "string"
  )
    throw forbidden("Owner required");
  return { kind: "owner", device: principal.device } as const;
}
export const ServerInfo = local("alex.server-info", {
  version: 5,
  params: {},
  members: {
    home: str(),
    port: num(),
    publicUrl: nullable(str()),
    allowedHosts: arr(str()),
    /** Whether the providers plugin fetches model catalogs from pi.dev; tests turn it off. */
    fetchModelCatalogs: bool(),
    missingFolderPollMs: int(),
  },
});
/** Host configuration for the voice helper. */
export const VoiceSettings = local("alex.voice-settings", {
  version: 1,
  params: {},
  members: { command: nullable(str()), idleMs: int() },
});
export const VOICE_IDLE_MS = 300_000;

export const OwnerAccesses = keyedRegistry<{
  access: Access;
  revoke: (revocation: Revocation, ctx: Context) => void;
}>("alex.owner-access");
