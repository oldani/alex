import {
  Clock,
  Code,
  FilePen,
  FilePlus,
  FileText,
  Search,
  SquareTerminal,
  Wrench,
  X,
} from "@lucide/solid";
import { dynamic } from "@solidjs/web";
import { createMemo, Match, Show, Switch } from "solid-js";
import { UnstyledButton } from "@/components/ui/button";
import { duration, toolInfo } from "@/state/tool-info";
import type { ToolItem } from "@/state/transcript";

const icons = {
  bash: SquareTerminal,
  read: FileText,
  edit: FilePen,
  write: FilePlus,
  codemode: Code,
  grep: Search,
  find: Search,
} as const;

const statusText = {
  running: "Running",
  waiting: "Waiting",
  error: "Failed",
  done: "Done",
} as const;

/** One tool call on one line: its icon, name, subject and status. Pressing it opens the call in Activity. */
export function ToolRow(props: {
  item: ToolItem;
  selected?: boolean;
  onOpen: (callId: string) => void;
}) {
  const info = createMemo(() => toolInfo(props.item));
  const Icon = dynamic(
    () => icons[props.item.call.name as keyof typeof icons] ?? Wrench,
  );
  return (
    <UnstyledButton
      data-call={props.item.call.id}
      aria-current={props.selected ? "true" : undefined}
      onClick={() => props.onOpen(props.item.call.id)}
      class={[
        "group/tool flex h-7 w-full min-w-0 cursor-default items-center gap-2 rounded-xl px-2 text-start text-sm text-subtle-foreground outline-none transition-hover select-none",
        "hover:bg-accent hover:text-accent-foreground focus-visible:ring-3 focus-visible:ring-ring/30 pointer-coarse:min-h-11",
        props.selected && "bg-selection text-foreground",
      ]}
    >
      <span class="sr-only">{statusText[info().status]}: </span>
      <Icon class="shrink-0 text-muted-foreground" aria-hidden="true" />
      <span
        class={[
          "shrink-0 font-medium",
          info().status === "running"
            ? "motion-safe:trace-shimmer"
            : "text-foreground",
        ]}
      >
        {info().name}
      </span>
      <Show when={info().subject}>
        <span
          class={[
            "min-w-0 flex-1 truncate",
            info().mono ? "font-mono text-xs" : "text-sm",
          ]}
        >
          <Show when={info().name === "bash"}>$ </Show>
          {info().subject}
        </span>
      </Show>
      <Show when={!info().subject}>
        <span class="flex-1" />
      </Show>
      <Show when={info().counts}>
        {(counts) => (
          <span class="shrink-0 font-mono text-xs tabular-nums">
            <span class="text-added">+{counts().additions}</span>{" "}
            <span class="text-removed">−{counts().deletions}</span>
          </span>
        )}
      </Show>
      <span class="flex shrink-0 items-center gap-1 font-mono text-xs text-muted-foreground tabular-nums">
        <Switch>
          <Match when={info().status === "waiting"}>
            <Clock aria-hidden="true" />
          </Match>
          <Match when={info().status === "error"}>
            <X aria-hidden="true" class="text-destructive" />
            <Show when={info().failedCalls}>
              <span class="text-destructive">{info().failedCalls} failed</span>
            </Show>
          </Match>
          <Match
            when={info().status === "done" && info().durationMs !== undefined}
          >
            {duration(info().durationMs ?? 0)}
          </Match>
        </Switch>
      </span>
    </UnstyledButton>
  );
}
