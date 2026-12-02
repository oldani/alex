import { Show } from "solid-js";
import { IconButton } from "@/components/ui/icon-button";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  formatTokens,
  type ContextLevel,
  type ContextUsage,
} from "@/state/context-usage";

const stroke: Record<ContextLevel, string> = {
  ok: "stroke-chart-1",
  warn: "stroke-chart-4",
  full: "stroke-chart-5",
};
const fill: Record<ContextLevel, string> = {
  ok: "bg-chart-1",
  warn: "bg-chart-4",
  full: "bg-chart-5",
};
const text: Record<ContextLevel, string> = {
  ok: "text-subtle-foreground",
  warn: "text-attention",
  full: "text-destructive",
};
/** The ring's circumference: r = 6. */
const LOOP = 2 * Math.PI * 6;

/**
 * A ring in the composer's footer that fills with the current branch's context. Hovering says how full it is and
 * how far compaction is; pressing opens the numbers and the conversation's spend.
 */
export function ContextMeter(props: {
  usage: ContextUsage;
  spend: { tokens: number; cost: number } | undefined;
}) {
  const percent = () => Math.round(props.usage.fraction * 100);
  const remaining = () =>
    `${formatTokens(props.usage.remaining)} until ${props.usage.until === "compaction" ? "compaction" : "the limit"}`;
  return (
    <Popover>
      <IconButton
        label="Context used"
        hint={`${percent()}% context · ${remaining()}`}
        side="top"
        as={(trigger) => <PopoverTrigger {...trigger} />}
        class="rounded-xl"
      >
        <svg
          viewBox="0 0 16 16"
          class="size-4 -rotate-90 fill-none stroke-[2.25]"
          aria-hidden="true"
        >
          <circle cx="8" cy="8" r="6" class="stroke-faint" />
          <circle
            cx="8"
            cy="8"
            r="6"
            stroke-linecap="round"
            stroke-dasharray={String(LOOP)}
            stroke-dashoffset={String(LOOP * (1 - props.usage.fraction))}
            class={[
              stroke[props.usage.level],
              "transition-[stroke-dashoffset,stroke] duration-300 ease-out motion-reduce:transition-none",
            ]}
          />
        </svg>
      </IconButton>
      <PopoverContent side="top" align="end" class="flex flex-col gap-3 p-4">
        <PopoverTitle class="text-base leading-none font-medium">
          Context
        </PopoverTitle>
        <div class="flex items-baseline justify-between font-mono text-sm tabular-nums">
          <span>
            {formatTokens(props.usage.tokens)}{" "}
            <span class="text-muted-foreground">
              / {formatTokens(props.usage.window)}
            </span>
          </span>
          <span class={["text-xs", text[props.usage.level]]}>{percent()}%</span>
        </div>
        <div
          role="meter"
          aria-label="Context used"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent()}
          class="h-1 overflow-hidden rounded-full bg-faint"
        >
          <div
            class={[
              "h-full origin-left rounded-full transition-transform duration-300 ease-out motion-reduce:transition-none",
              fill[props.usage.level],
            ]}
            style={{ transform: `scaleX(${props.usage.fraction})` }}
          />
        </div>
        <dl class="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-xs">
          <dt class="text-muted-foreground">
            {props.usage.until === "compaction"
              ? "Until compaction"
              : "Until the limit"}
          </dt>
          <dd class="text-end font-mono text-subtle-foreground tabular-nums">
            {formatTokens(props.usage.remaining)}
          </dd>
          <Show when={props.spend}>
            {(spend) => (
              <>
                <dt class="whitespace-nowrap text-muted-foreground">
                  Spend, all branches
                </dt>
                <dd class="text-end font-mono text-subtle-foreground tabular-nums">
                  {formatTokens(spend().tokens)} tokens · $
                  {spend().cost.toFixed(2)}
                </dd>
              </>
            )}
          </Show>
        </dl>
      </PopoverContent>
    </Popover>
  );
}
