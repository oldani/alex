import { PluginError, isChordError } from "@earendil-works/chord";
import type { CreateInput } from "@plugins/conversations/contract";
import { Conversations } from "@plugins/conversations/contract";
import { action, until } from "solid-js";
import { errorText } from "@/lib/errors";
import { contract } from "@/lib/chord/primitives";
import { context, owner, ready, type Chord } from "./chord";

export type StartsData = {
  create(input: CreateInput): Promise<{ conversationId: string }>;
};

export function chordStarts(chord: Chord): StartsData {
  const held = contract(chord, Conversations, () => ({}));
  return {
    async create(input) {
      return owner(await ready(held.ref)).create(input, context());
    },
  };
}

/** Refusals of the worktree a start asked for: shown beside the branch picker. */
export const WORKTREE_CODES = new Set([
  "branch_exists",
  "branch_invalid",
  "branch_not_found",
  "worktree_failed",
  "not_git",
]);
const REFUSING_CODES = new Set([
  "model_unavailable",
  "project_missing",
  "project_not_found",
  ...WORKTREE_CODES,
]);

/** Whether the server refused `error`'s call for good; anything else may be a lost answer. */
export const refused = (error: unknown) =>
  isChordError(error, "invalid") ||
  isChordError(error, "forbidden") ||
  (error instanceof PluginError && REFUSING_CODES.has(error.code));

/** Tries after a lost answer, before giving up and saying why. */
export const GIVE_UP = 6;

/** How long a start waits for the page to reconnect before it gives the message back. */
export const RECONNECT_WAIT_MS = 60_000;

export type StartResult =
  | { ok: true; conversationId: string }
  /** The server refused it for good. */
  | { ok: false; refused: true; message: string; code: string | undefined }
  /**
   * No answer came: the conversation may exist. Sending it again with the same `id` and `requestId` answers the same
   * conversation, never a second one.
   */
  | { ok: false; refused: false; message: string; code: string | undefined };

/**
 * Starts a conversation. A lost answer is asked again with the same `id` and `requestId` once the page is connected,
 * up to GIVE_UP tries and waiting at most RECONNECT_WAIT_MS for the connection; then it resolves as uncertain.
 */
export function createStart(
  starts: StartsData,
  connected: () => boolean,
  wait = RECONNECT_WAIT_MS,
): (input: CreateInput) => Promise<StartResult> {
  return action(function* (input: CreateInput) {
    for (let attempt = 1; ; attempt++) {
      try {
        const answer: { conversationId: string } = yield starts.create(input);
        return { ok: true, conversationId: answer.conversationId } as const;
      } catch (error) {
        const code = error instanceof PluginError ? error.code : undefined;
        if (refused(error))
          return {
            ok: false,
            refused: true,
            message: errorText(error),
            code,
          } as const;
        if (attempt >= GIVE_UP)
          return {
            ok: false,
            refused: false,
            message: "Alex didn't answer. Send again to retry.",
            code,
          } as const;
      }
      try {
        yield until(connected, { timeout: wait });
      } catch {
        return {
          ok: false,
          refused: false,
          message: "Alex is unreachable. Send again once it's back.",
          code: undefined,
        } as const;
      }
    }
  });
}
