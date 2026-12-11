// Adapted from pi/apps/p2/src/runtime/chord.ts (MIT).
import type { JsonValue } from "@earendil-works/chord/json";
import {
  PluginError,
  createHost as chordCreateHost,
  forbidden as chordForbidden,
  defineFacet as chordDefineFacet,
  type HostOptions,
  type Ctx as ChordCtx,
  type Self as ChordSelf,
} from "@earendil-works/chord";
import { remote, str } from "@earendil-works/chord";
import {
  principalKey,
  revokedBy,
  isOwner,
  conversationHost,
  type AlexPrincipal,
  type Revocation,
} from "#src/hosts/identities.ts";
export * from "#src/hosts/identities.ts";
import type { ConversationId } from "#src/hosts/identities.ts";
/**
 * Held by the server to start a conversation's worker, as after a restart; it has no members. 2: a new base (ticks
 * replaced variants; older versions are refused, their pages reload).
 */
export const ConversationWorker = remote("alex.conversation-worker", {
  version: 2,
  params: { conversation: str<ConversationId>() },
  hostAddress: conversationHost,
});
/**
 * A request ID: printable ASCII. Durable refuses an empty, NUL or lone-surrogate one inside the transaction, so the
 * contract boundary refuses them first.
 */
export const requestIdSchema = str({ min: 1, max: 200, pattern: "^[!-~]+$" });
export {
  modelSchema,
  contentSchema,
  conversationSummarySchema,
  metaFields,
  metaSchema,
  textOf,
  newWorktreeSchema,
  type ChatMeta,
  type NewWorktree,
} from "./input.ts";
export {
  projectList,
  projectMethods,
  type Project,
  type ProjectBranches,
  type DirectoryEntry,
  type DirectoryListing,
  type FileSuggestion,
  type FileSearchResult,
  fileSearch,
} from "./projects.ts";
export {
  remote,
  local,
  method,
  defineDocument,
  defineJob,
  defineTable,
  listOf,
  whileFollowed,
  allow,
  deny,
  evolveTable,
  query,
  queries,
  eq,
  inArray,
  invalid,
  forbidden,
  broken,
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
/** `method`, refusing a caller that is not an owner: an owner-only member's own method (its context comes last). */
export const ownerOnly =
  <A extends unknown[], R>(method: (...args: [...A, Ctx]) => Promise<R>) =>
  (...args: [...A, Ctx]): Promise<R> => {
    const ctx = args[args.length - 1] as Ctx;
    requireOwner(ctx.principal);
    return method(...args);
  };
/** `names` of `target` (a local reference), each `ownerOnly`: an owner-only contract forwarding to its data object. */
export function ownerMethods<T, const K extends keyof T>(
  target: T,
  names: readonly K[],
): Pick<T, K> {
  return Object.fromEntries(
    names.map((name) => [
      name,
      ownerOnly(target[name] as (...args: [Ctx]) => Promise<unknown>),
    ]),
  ) as Pick<T, K>;
}
export {
  grantBy,
  notGranted,
  ungranted,
  live,
  granted,
  expectGranted,
  type With,
  type GrantedRef,
  followNative,
  keyedRegistry,
  keyedOf,
  serveKeyed,
  signalOf,
  until,
  hostErrorText,
} from "./refs.ts";
/** Alex domain error codes, safe to expose over links. */
export type ErrorCode =
  | "artifact_not_found"
  | "artifact_too_large"
  | "branch_not_found"
  | "branch_exists"
  | "branch_invalid"
  | "worktree_failed"
  | "worktree_not_found"
  | "worktree_busy"
  | "worktree_changed"
  | "worktree_moved"
  | "worktree_removed"
  | "commit_not_found"
  | "nothing_to_review"
  | "review_not_found"
  | "conversation_not_found"
  | "conversation_busy"
  | "conversation_deleted"
  | "model_unavailable"
  | "submission_not_found"
  | "provider_not_found"
  | "login_not_found"
  | "prompt_not_found"
  | "device_not_found"
  | "project_exists"
  | "project_not_found"
  | "project_missing"
  | "not_a_folder"
  | "not_git"
  | "permission_denied"
  | "git_unavailable"
  | "git_busy"
  | "nothing_to_commit"
  | "git_identity_missing"
  | "commit_failed"
  | "checkout_failed"
  | "bad_path"
  | "folder_not_found"
  | "mcp_server_not_found"
  | "mcp_not_connected"
  | "mcp_sign_in"
  | "file_search_unavailable";
/** A safe domain error that crosses links: `PluginError` with a known code. */
export const domainError = (
  code: ErrorCode,
  message: string,
  details?: JsonValue,
) => new PluginError(code, message, details);
/** pi-ai's thinking levels, lowest first (the order drives clamping), and their schema. */
export {
  MODEL_THINKING_LEVELS as THINKING_LEVELS,
  ModelThinkingLevelSchema as thinkingSchema,
} from "@earendil-works/pi-ai/providers/model-schema";
