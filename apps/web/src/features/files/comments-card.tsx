import { MessageSquare } from "lucide-react";
import { MessageCard } from "@/components/message-card";
import type { splitComments } from "./comments";

/** A sent message's `<review-comments>` block as a card: each comment's location, quote, and note. */
export function CommentsCard({
  split,
}: {
  split: NonNullable<ReturnType<typeof splitComments>>;
}) {
  return (
    <span className="flex flex-col gap-2">
      {split.before && <span>{split.before}</span>}
      <MessageCard
        icon={<MessageSquare className="size-4 shrink-0" />}
        title={`Comments · ${split.comments.length}`}
      >
        <ol className="flex flex-col gap-3">
          {split.comments.map((comment, index) => (
            // oxlint-disable-next-line react/no-array-index-key -- a sent message's comments never change.
            <li key={index} className="flex min-w-0 flex-col gap-1">
              <span className="text-sm">
                <span className="font-mono">{comment.location}</span>{" "}
                <span className="text-muted-foreground">({comment.place})</span>
              </span>
              <pre className="max-h-40 overflow-auto rounded-md bg-muted p-2 text-xs">
                {comment.quote}
              </pre>
              {comment.note && (
                <span className="text-sm whitespace-pre-wrap">
                  {comment.note}
                </span>
              )}
            </li>
          ))}
        </ol>
      </MessageCard>
    </span>
  );
}
