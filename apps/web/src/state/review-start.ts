import type { ConversationId } from "@alex/app/v1";
import { PluginError } from "@earendil-works/chord";
import type { TargetInput } from "@plugins/reviews/contract";
import type { ModelSelection, ThinkingLevel } from "@plugins/settings/contract";
import { action, until } from "solid-js";
import type { AppData } from "@/data/app-data";
import { GIVE_UP, RECONNECT_WAIT_MS } from "@/data/start";
import { errorText, refusedBy } from "@/lib/errors";
import { uuidv7, newConversationId } from "@/lib/ids";

export type ReviewInput = {
  parent: ConversationId;
  target: TargetInput;
  instructions: string;
  autoReport: boolean;
  model: ModelSelection;
  thinking: ThinkingLevel;
};

/**
 * Prepares and starts a review of `parent`. A lost answer to the start is asked again with the same IDs once the page
 * is connected, so it never makes two reviews; a refusal resolves with its message, and nothing is created.
 */
export function createReviewStart(data: AppData) {
  const connected = () => data.connection().kind === "connected";
  return action(function* (input: ReviewInput) {
    let prepared;
    try {
      prepared = (yield data.reviews.prepare({
        parent: input.parent,
        target: input.target,
        instructions: input.instructions,
        autoReport: input.autoReport,
      })) as Awaited<ReturnType<AppData["reviews"]["prepare"]>>;
    } catch (error) {
      return { ok: false, message: errorText(error) } as const;
    }
    const start = {
      id: newConversationId(),
      requestId: uuidv7(),
      parent: input.parent,
      target: prepared.target,
      content: prepared.content,
      model: input.model,
      thinking: input.thinking,
    };
    for (let attempt = 1; ; attempt++) {
      try {
        yield data.reviews.start(start);
        return { ok: true, id: start.id } as const;
      } catch (error) {
        // A plugin's error is the server's answer, never a lost one.
        if (
          refusedBy(error) ||
          error instanceof PluginError ||
          attempt >= GIVE_UP
        )
          return { ok: false, message: errorText(error) } as const;
      }
      try {
        yield until(connected, { timeout: RECONNECT_WAIT_MS });
      } catch {
        return {
          ok: false,
          message:
            "Alex is unreachable. Start the review again once it's back.",
        } as const;
      }
    }
  });
}
