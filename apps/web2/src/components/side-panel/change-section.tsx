import { ChevronRight } from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { SectionLabel } from "@/components/ui/section-label";

/** Staged, Changes or Commits: a collapsible list with its count and actions in the header. */
export function ChangeSection(props: {
  title: string;
  count: number | string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions?: JSX.Element;
  children: JSX.Element;
}) {
  return (
    <Collapsible open={props.open} onOpenChange={props.onOpenChange}>
      <div class="flex h-8 items-center gap-1 pe-1">
        <CollapsibleTrigger class="group flex h-8 min-w-0 flex-1 cursor-default items-center gap-2 rounded-xl px-2 text-start outline-none transition-hover hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/30">
          <SectionLabel>{props.title}</SectionLabel>
          <span class="font-mono text-xs text-subtle-foreground tabular-nums">
            {props.count}
          </span>
          <ChevronRight
            size={12}
            class="text-muted-foreground transition-[rotate] duration-200 ease-out group-data-open:rotate-90"
          />
        </CollapsibleTrigger>
        <span class="flex items-center">{props.actions}</span>
      </div>
      <CollapsiblePanel>{props.children}</CollapsiblePanel>
    </Collapsible>
  );
}
