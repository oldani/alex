import { Check, RotateCcw } from "@lucide/solid";
import { useContext } from "solid-js";
import { UnstyledButton } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { errorText } from "@/lib/errors";
import { StatusDot } from "@/components/ui/status-dot";
import { age } from "@/lib/time";
import { AppStateContext } from "@/state/app-state";
import type { SidebarRow } from "@/state/sidebar";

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
  const settled = () => props.entry.row.settled;
  const settle = () =>
    state.data.conversations
      .settle(props.entry.row.id, !settled())
      .catch((error: unknown) =>
        state.toaster(errorText(error), { duration: 5000 }),
      );
  return (
    <div class="group/row relative">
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
          <span class="shrink-0 font-mono text-xs text-muted-foreground tabular-nums group-hover/row:invisible group-focus-within/row:invisible pointer-coarse:visible">
            {age(props.entry.row.updatedAt, state.now())}
          </span>
        </span>
        <span
          class={[
            "truncate text-sm pointer-coarse:pe-10",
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
      {/* Shown on hover and keyboard focus, at once; always on touch, which has no hover. */}
      <IconButton
        label={`${settled() ? "Reopen" : "Settle"} ${props.entry.row.title}`}
        size="xs"
        side="right"
        onClick={() => void settle()}
        class="absolute end-1.5 top-1.5 bg-sidebar opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 pointer-coarse:top-auto pointer-coarse:bottom-1 pointer-coarse:opacity-100"
      >
        {settled() ? <RotateCcw /> : <Check />}
      </IconButton>
    </div>
  );
}
