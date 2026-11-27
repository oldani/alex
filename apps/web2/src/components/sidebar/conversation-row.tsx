import { useContext } from "solid-js";
import { UnstyledButton } from "@/components/ui/button";
import { StatusDot } from "@/components/ui/status-dot";
import { age } from "@/lib/time";
import { AppStateContext, type SidebarRow } from "@/state/app-state";

const spoken = {
  attention: "Needs you: ",
  working: "Running: ",
  settled: "Settled: ",
} as const;

export function ConversationRow(props: {
  entry: SidebarRow;
  selected: boolean;
  onOpen: (id: string) => void;
}) {
  const state = useContext(AppStateContext);
  return (
    <UnstyledButton
      aria-current={props.selected ? "page" : undefined}
      onClick={() => props.onOpen(props.entry.row.id)}
      class={[
        "relative flex w-full cursor-default flex-col items-stretch gap-0.5 rounded-xl px-3 py-2 text-start outline-none select-none transition-hover hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/30",
        {
          "bg-selection hover:bg-selection": props.selected,
          "before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-attention":
            props.entry.group === "attention",
        },
      ]}
    >
      <span class="flex items-center gap-2">
        <StatusDot tone={props.entry.group} />
        <span class="sr-only">{spoken[props.entry.group]}</span>
        <span class="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
          {props.entry.projectName}
        </span>
        <span class="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
          {age(props.entry.row.updatedAt, state.now())}
        </span>
      </span>
      <span
        class={[
          "truncate text-sm",
          props.entry.unread
            ? "font-medium text-foreground"
            : props.entry.group === "settled"
              ? "text-subtle-foreground"
              : "text-sidebar-foreground",
        ]}
      >
        {props.entry.row.title}
      </span>
    </UnstyledButton>
  );
}
