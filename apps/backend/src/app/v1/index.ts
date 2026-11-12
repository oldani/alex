// Adapted from pi/apps/p2/src/runtime/chord.ts (MIT).
import {
  createHost as chordCreateHost,
  forbidden as chordForbidden,
  defineFacet as chordDefineFacet,
  type HostOptions,
  type Ctx as ChordCtx,
  type Self as ChordSelf,
} from "@earendil-works/chord";
import {
  principalKey,
  revokedBy,
  isOwner,
  type AlexPrincipal,
  type Revocation,
} from "../../hosts/identities.ts";
export * from "../../hosts/identities.ts";
export {
  remote,
  local,
  method,
  defineState,
  defineTable,
  query,
  eq,
  invalid,
  forbidden,
  PluginError,
  constant,
  json,
  defineRegistry,
  keyedEntries,
  str,
  num,
  int,
  bool,
} from "@earendil-works/chord";
export {
  arr,
  compile,
  lit,
  map,
  nullable,
  obj,
  oneOf,
  opt,
  union,
  unknown,
  type Static,
  type Schema,
} from "@earendil-works/pi-schema";
export type {
  Reference,
  Contract,
  Watchable,
  HostError,
  FacetHost,
  FacetSelf,
} from "@earendil-works/chord";
export const createHost = (options: HostOptions<AlexPrincipal, Revocation>) =>
  chordCreateHost<AlexPrincipal, Revocation>({
    principalKey,
    revokedBy,
    ...options,
  });
export const defineFacet = chordDefineFacet<AlexPrincipal>;
export type Ctx = ChordCtx<AlexPrincipal>;
export type Self = ChordSelf<AlexPrincipal>;
export function requireOwner(principal: AlexPrincipal | undefined) {
  if (!principal || !isOwner(principal)) throw chordForbidden("Owner required");
  return principal;
}
export {
  inVariant,
  expectVariant,
  followNative,
  keyedRegistry,
  serveKeyed,
  signalOf,
  until,
  hostErrorText,
} from "./refs.ts";
export type ErrorCode =
  | "forbidden_host"
  | "forbidden_origin"
  | "bad_request"
  | "not_found"
  | "conversation_not_found"
  | "conversation_busy"
  | "conversation_deleted"
  | "model_unavailable"
  | "internal"
  | "invalid_key"
  | "provider_unreachable"
  | "provider_not_found"
  | "login_not_found"
  | "prompt_not_found"
  | "project_exists"
  | "project_not_found"
  | "project_missing"
  | "not_a_folder"
  | "not_git"
  | "permission_denied"
  | "git_unavailable"
  | "bad_path"
  | "folder_not_found";
