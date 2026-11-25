import { Link } from "wouter";
import { ChevronDown, ScanSearch } from "lucide-react";
import { Markdown } from "@/components/markdown";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { MessageCard } from "@/components/message-card";
import { splitReport, splitReviewPrompt } from "./review-text";

/** Whether a user message's text has review parts that `ReviewText` folds. */
export const isReviewText = (text: string) =>
  !!(splitReport(text) ?? splitReviewPrompt(text));

/**
 * A user message's text with its review parts folded: a report shows as a card, and a review's first message shows its
 * heading and instructions, with the whole prompt behind **Show prompt**. Check `isReviewText` first.
 */
export function ReviewText({ text }: { text: string }) {
  const report = splitReport(text);
  if (report)
    return (
      <span className="flex flex-col gap-2">
        {report.before && <span>{report.before}</span>}
        <MessageCard
          icon={<ScanSearch className="size-4 shrink-0" />}
          title="Review report"
        >
          <Markdown text={report.report} />
          <Link
            href={`/c/${report.conversation}`}
            className="text-sm underline underline-offset-2"
          >
            Open the review
          </Link>
        </MessageCard>
        {report.after && (
          <span className="text-sm text-muted-foreground">{report.after}</span>
        )}
      </span>
    );
  const prompt = splitReviewPrompt(text);
  if (prompt)
    return (
      <span className="flex flex-col gap-2">
        <span>{prompt.heading}</span>
        {prompt.instructions && <span>{prompt.instructions}</span>}
        <Collapsible className="text-sm">
          <CollapsibleTrigger className="group flex min-h-11 items-center gap-1 text-muted-foreground underline-offset-2 hover:underline md:min-h-8">
            <ChevronDown className="size-4 transition-transform group-data-[panel-open]:rotate-180" />
            Show prompt
          </CollapsibleTrigger>
          <CollapsibleContent className="whitespace-pre-wrap text-muted-foreground">
            {text}
          </CollapsibleContent>
        </Collapsible>
      </span>
    );
  return text;
}
