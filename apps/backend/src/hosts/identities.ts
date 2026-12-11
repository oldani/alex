import { hostKind, str, type Brand } from "@earendil-works/chord";
/** An Alex conversation's ID: its catalog row and its worker. Durable's own `ConversationId` is one of its branches. */
export type ConversationId = Brand<string, "alex.conversation">;
/** A UUIDv7, as `uuidv7()` makes them. */
export const UUIDV7 =
  "^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$";
/** A conversation's ID: a UUIDv7. Also a worktree's ID and its folder's name. */
export const conversationIdSchema = str<ConversationId>({ pattern: UUIDV7 });
const uuidv7 = new RegExp(UUIDV7);
/** Whether `value`, as from a URL, is a conversation's ID. */
export const isConversationId = (value: string): value is ConversationId =>
  uuidv7.test(value);
/** A project's ID: a row of the server's projects table. */
export type ProjectId = Brand<string, "alex.project">;
export const Server = hostKind("server");
export const Conversation = hostKind("conversation", {
  id: str<ConversationId>(),
});
export type AlexPrincipal =
  | { readonly kind: "owner"; readonly device: string }
  | { readonly kind: "server" }
  | {
      readonly kind: "worker";
      readonly conversation: ConversationId;
      readonly generation: number;
    };
export type Revocation =
  | { readonly device: string }
  | { readonly owners: true };
export const principalKey = (p: AlexPrincipal) =>
  // Chord 1.5.2 revokes objects by their creating principal, not individual holders.
  // Remote views must be device-keyed; their host-lifetime local data objects stay shared.
  p.kind === "owner"
    ? `owner:${p.device}`
    : p.kind === "worker"
      ? `worker:${p.conversation}`
      : p.kind;
export const revokedBy = (p: AlexPrincipal): Revocation[] =>
  p.kind === "owner" ? [{ device: p.device }, { owners: true }] : [];
export const isOwner = (
  p: AlexPrincipal,
): p is Extract<AlexPrincipal, { kind: "owner" }> => p.kind === "owner";
export const serverHost = () => Server();
export const conversationHost = ({
  conversation,
}: {
  conversation: ConversationId;
}) => Conversation({ id: conversation });
