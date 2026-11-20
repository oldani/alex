import {
  local,
  str,
  num,
  int,
  arr,
  nullable,
  keyedRegistry,
  bool,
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
export const ServerInfo = local("alex.server-info", {
  version: 3,
  params: {},
  members: {
    home: str(),
    port: num(),
    publicUrl: nullable(str()),
    allowedHosts: arr(str()),
    voiceHelper: nullable(str()),
    voiceIdleMs: int(),
    /** Whether the providers plugin fetches model catalogs from pi.dev; tests turn it off. */
    fetchModelCatalogs: bool(),
  },
});
export const OwnerAccesses = keyedRegistry<{
  access: Access;
  revoke: (revocation: Revocation, ctx: Context) => void;
}>("alex.owner-access");
