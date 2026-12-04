import { ScanSearch } from "@lucide/solid";
import { useNavigate } from "@solidjs/router";
import type { Review } from "@plugins/reviews/contract";
import { targetHint } from "@plugins/reviews/prompt";
import { useContext } from "solid-js";
import { Button } from "@/components/ui/button";
import { AppStateContext } from "@/state/app-state";
import { ConversationContext } from "@/state/conversation";
import { REPORT_BACK } from "@/state/review-form";

/** Above a review's transcript: what it reviews, the way back to the reviewed conversation, and Report back. */
export function ReviewBar(props: { review: Review }) {
  const state = useContext(AppStateContext);
  const conversation = useContext(ConversationContext);
  const parent = state.data.conversations.useRow(() => props.review.parent);
  const navigate = useNavigate();
  return (
    <div class="border-b border-border">
      <div class="mx-auto flex h-10 w-full max-w-3xl min-w-0 items-center gap-2 px-4 text-sm md:px-6">
        <ScanSearch class="shrink-0 text-muted-foreground" />
        <span class="min-w-0 flex-1 truncate text-subtle-foreground">
          <span class="max-md:hidden">Reviewing </span>
          {targetHint(props.review.target)}
        </span>
        <a
          href={`/c/${props.review.parent}`}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey) return;
            event.preventDefault();
            navigate(`/c/${props.review.parent}`);
          }}
          class="max-w-2/5 shrink-0 truncate text-link underline decoration-link/40 underline-offset-2 hover:decoration-current"
        >
          <span class="md:hidden">Reviewed conversation</span>
          <span class="max-md:hidden">
            for {parent()?.title ?? "the reviewed conversation"}
          </span>
        </a>
        <Button
          size="sm"
          disabled={conversation.working() || !parent()}
          onClick={() => conversation.send(REPORT_BACK, "steer")}
        >
          Report back
        </Button>
      </div>
    </div>
  );
}
