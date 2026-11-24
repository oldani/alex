import { Link } from "wouter";
import { ScanSearch } from "lucide-react";
import { useVariant, useWatch } from "@earendil-works/chord/react";
import { ConversationRow } from "@plugins/conversations/contract";
import type { Review } from "@plugins/reviews/contract";
import { targetHint } from "@plugins/reviews/prompt";
import { Button } from "@/components/ui/button";
import { useOptionalHold } from "@/lib/chord";
import type { ActiveConversation } from "@/features/conversations/use-active-conversation";

/** What the Report back button asks the reviewer. */
export const REPORT_BACK =
  "Report back now: call `report_review` with your open and fixed findings.";

/** Above a review's transcript: what it reviews, for which conversation, and Report back. */
export function ReviewBar({
  review,
  active,
}: {
  review: Review;
  active: ActiveConversation;
}) {
  const held = useOptionalHold(ConversationRow, { id: review.parent });
  const parent = useWatch(useVariant(held, "owner")?.row);
  const hint = targetHint(review.target);
  return (
    <div className="mx-auto flex w-full max-w-3xl min-w-0 items-center gap-2 border-b px-3 py-1.5 text-sm md:px-8">
      <ScanSearch className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate" title={hint}>
        <span className="max-md:hidden">Reviewing </span>
        {hint}
      </span>
      {/* Apart from the hint, so truncating it never hides the way back. */}
      <Link
        href={`/c/${review.parent}`}
        className="flex min-h-11 max-w-[40%] shrink-0 items-center underline underline-offset-2 md:min-h-8"
      >
        <span className="truncate">
          <span className="md:hidden">Main conversation</span>
          <span className="hidden md:inline">
            for {parent?.title ?? "the main conversation"}
          </span>
        </span>
      </Link>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="shrink-0 pointer-coarse:min-h-11"
        disabled={active.working || !parent}
        onClick={() => active.submit(REPORT_BACK, "steer")}
      >
        Report back
      </Button>
    </div>
  );
}
