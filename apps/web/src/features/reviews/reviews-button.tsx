import { useState } from "react";
import { useLocation } from "wouter";
import { Plus, ScanSearch } from "lucide-react";
import { targetHint } from "@plugins/reviews/prompt";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { useIsMobile } from "@/hooks/use-mobile";
import { useFolderFiles } from "@/features/files/use-folder-files";
import { openReview } from "./review-store";
import { useConversationReviews, useWorkingConversations } from "./use-reviews";

const capitalized = (text: string) => text[0]?.toUpperCase() + text.slice(1);

/**
 * The open conversation's reviews and **New review…**: a popover on a desktop, a bottom sheet on a phone. Hidden when
 * the conversation's folder isn't a Git repository, and on a phone until there is a review.
 */
export function ReviewsButton({ conversation }: { conversation: string }) {
  const files = useFolderFiles();
  const reviews = useConversationReviews(conversation);
  const working = useWorkingConversations();
  const mobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const [, navigate] = useLocation();
  const count = reviews?.length ?? 0;
  // A phone's header has no room to spare: there the button shows only once there are reviews to open, and a review
  // starts from `/review` or the Changes panel.
  if (!files.repo || (mobile && count === 0)) return null;
  const list = (
    <div className="grid gap-0.5 p-1">
      <Button
        variant="ghost"
        className="min-h-11 w-full justify-start md:min-h-9"
        onClick={() => {
          setOpen(false);
          openReview({ parent: conversation });
        }}
      >
        <Plus data-icon="inline-start" />
        New review…
      </Button>
      {reviews?.map((review) => (
        <Button
          key={review.id}
          variant="ghost"
          className="h-auto min-h-11 w-full min-w-0 justify-start gap-2 overflow-hidden py-2 md:min-h-9"
          onClick={() => {
            setOpen(false);
            navigate(`/c/${review.id}`);
          }}
        >
          {working(review.id) ? (
            <Spinner aria-label="Working" />
          ) : (
            <ScanSearch data-icon="inline-start" />
          )}
          <span className="min-w-0 flex-1 truncate text-start">
            {capitalized(targetHint(review.target))}
          </span>
          {review.reports > 0 && (
            <span className="shrink-0 text-xs text-muted-foreground">
              {review.reports === 1 ? "Reported" : `${review.reports} reports`}
            </span>
          )}
        </Button>
      ))}
    </div>
  );
  const trigger = {
    variant: "ghost",
    size: "icon",
    className: "relative aria-expanded:bg-muted max-md:size-11",
    "aria-label": count ? `Reviews, ${count}` : "Reviews",
    title: "Reviews",
  } as const;
  const icon = (
    <>
      <ScanSearch className="size-4.5" />
      {count > 0 && (
        <span
          aria-hidden
          className="pointer-events-none absolute -end-1 -top-1 min-w-4 rounded-full bg-primary px-1 text-center text-[10px] leading-4 font-medium text-primary-foreground tabular-nums ring-2 ring-background max-md:end-0 max-md:top-0"
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </>
  );
  if (mobile)
    return (
      <>
        <Button {...trigger} aria-expanded={open} onClick={() => setOpen(true)}>
          {icon}
        </Button>
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent
            side="bottom"
            className="max-h-[85dvh] gap-0 pb-[env(safe-area-inset-bottom)]"
          >
            <SheetTitle className="px-4 pt-4 pb-2 text-base">
              Reviews
            </SheetTitle>
            <div className="min-h-0 overflow-y-auto overscroll-contain">
              {list}
            </div>
          </SheetContent>
        </Sheet>
      </>
    );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button {...trigger} />}>{icon}</PopoverTrigger>
      <PopoverContent align="end" className="w-80 gap-0 p-0">
        <PopoverTitle className="sr-only">Reviews</PopoverTitle>
        <div className="max-h-80 overflow-y-auto overscroll-contain">
          {list}
        </div>
      </PopoverContent>
    </Popover>
  );
}
