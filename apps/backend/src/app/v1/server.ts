import { local, str, num, arr, nullable, keyedRegistry } from "./index.ts";
import type { OwnerAccess as Access } from "../../auth/owner-access.ts";
import type { Revocation } from "../../hosts/identities.ts";
import type { Context } from "@earendil-works/chord/context";
export type { WorkerInit } from "./worker.ts";
export const ConversationWorkers = keyedRegistry<
  import("../../hosts/conversation-workers.ts").ConversationWorkers
>("alex.conversation-workers");
export { Http, Authenticators } from "@earendil-works/chord/http";
export { linkOrigin } from "../../config.ts";
export const ServerInfo = local("alex.server-info", {
  version: 1,
  params: {},
  members: {
    home: str(),
    port: num(),
    publicUrl: nullable(str()),
    allowedHosts: arr(str()),
  },
});
export const OwnerAccesses = keyedRegistry<{
  access: Access;
  revoke: (revocation: Revocation, ctx: Context) => void;
}>("alex.owner-access");
