import { hostKind, str } from "@earendil-works/chord";
export const Server = hostKind("server");
export const Conversation = hostKind("conversation", { id: str() });
export type AlexPrincipal =
  | { readonly kind: "owner"; readonly device: string }
  | { readonly kind: "server" }
  | {
      readonly kind: "worker";
      readonly conversation: string;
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
export const conversationHost = ({ conversation }: { conversation: string }) =>
  Conversation({ id: conversation });
