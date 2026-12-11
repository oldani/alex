// Adapted from pi/apps/p2/plugins/mcp/leases.ts (MIT).
// The rules of MCP leases, as pure functions over the lease list: a conversation's worker leases its folder for its
// generation (a newer generation takes the conversation over, an older one is refused), its calls go through the
// lease only from the incarnation that set it, and its view's end releases it.
import type { ConversationId } from "@alex/app/v1";

/** A conversation worker's lease on the servers, in its folder, from the generation and incarnation that set it. */
export type Lease = {
  readonly conversation: ConversationId;
  readonly cwd: string;
  readonly generation: number;
  readonly incarnation: string;
};

/** Who asks: one incarnation of one generation of a conversation's worker. */
export type LeaseCaller = {
  readonly conversation: ConversationId;
  readonly generation: number;
  readonly incarnation: string;
};

/** `lease`'s outcome: the new lease list, or why the caller may not lease. */
export type Leased =
  | { readonly kind: "set"; readonly leases: Lease[] }
  | { readonly kind: "refused"; readonly reason: string };

/** The lease `call` goes through: held by the caller, none, or another incarnation's. */
export type LeaseHeld =
  | { readonly kind: "held"; readonly lease: Lease }
  | { readonly kind: "none" }
  | { readonly kind: "stale" };

/** `caller`'s conversation leases the servers in `cwd`, replacing an older generation's lease; a newer one refuses. */
export function lease(
  leases: readonly Lease[],
  caller: LeaseCaller,
  cwd: string,
): Leased {
  const own = leases.find((l) => l.conversation === caller.conversation);
  if (own !== undefined && own.generation > caller.generation)
    return {
      kind: "refused",
      reason: "A newer worker of this conversation holds its MCP servers",
    };
  const { conversation, generation, incarnation } = caller;
  return {
    kind: "set",
    leases: [
      ...leases.filter((l) => l.conversation !== conversation),
      { conversation, cwd, generation, incarnation },
    ],
  };
}

/** The lease `caller` calls through. */
export function heldLease(
  leases: readonly Lease[],
  caller: LeaseCaller,
): LeaseHeld {
  const found = leases.find((l) => l.conversation === caller.conversation);
  if (found === undefined) return { kind: "none" };
  return found.incarnation === caller.incarnation &&
    found.generation === caller.generation
    ? { kind: "held", lease: found }
    : { kind: "stale" };
}

/** `leases` without `conversation`'s lease (its view ended). */
export function release(
  leases: readonly Lease[],
  conversation: ConversationId,
): Lease[] {
  return leases.filter((l) => l.conversation !== conversation);
}
