import { Minus, Plus, Undo2 } from "@lucide/solid";
import type { WorkingChange } from "@plugins/files/contract";
import { Show } from "solid-js";
import { UnstyledButton } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import {
  fileName,
  folderOf,
  statusColor,
  statusLetter,
  type ChangeStage,
} from "./panel-context";

export type RowActions = {
  stage(path: string): Promise<unknown>;
  unstage(path: string): Promise<unknown>;
  discard(path: string): Promise<unknown>;
};

/** One change in Staged or Changes: opens its diff, with Stage, Unstage or Discard beside it. */
export function ChangeRow(props: {
  change: WorkingChange;
  stage: ChangeStage;
  actions: RowActions;
  onOpen: () => void;
}) {
  const kind = () =>
    props.stage === "staged" ? props.change.staged : props.change.unstaged;
  const letter = () =>
    props.change.status === "conflicted" ? "C" : statusLetter(kind());
  const name = () => fileName(props.change.path);
  return (
    <li
      data-change-row={props.stage}
      data-path={props.change.path}
      class="group flex h-8 items-center gap-1 rounded-xl pe-1 transition-hover hover:bg-sidebar-accent pointer-coarse:h-11"
    >
      <UnstyledButton
        data-open=""
        aria-label={`${name()}, ${props.stage === "staged" ? "staged" : "not staged"}`}
        onClick={() => props.onOpen()}
        class="flex h-full min-w-0 flex-1 cursor-default items-center gap-2 rounded-xl ps-2 text-start outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
      >
        <span class="shrink-0 truncate text-sm">{name()}</span>
        <span class="min-w-0 flex-1 truncate-start text-xs text-muted-foreground">
          <bdi>{folderOf(props.change.path)}</bdi>
        </span>
      </UnstyledButton>
      <span class="flex shrink-0 items-center opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
        <Show
          when={props.stage === "unstaged"}
          fallback={
            <IconButton
              label="Unstage"
              size="xs"
              data-action="unstage"
              onClick={() => props.actions.unstage(props.change.path)}
            >
              <Minus />
            </IconButton>
          }
        >
          <Show when={props.change.status !== "conflicted"}>
            <IconButton
              label="Discard changes"
              size="xs"
              data-action="discard"
              onClick={() => props.actions.discard(props.change.path)}
            >
              <Undo2 />
            </IconButton>
          </Show>
          <IconButton
            label="Stage"
            size="xs"
            data-action="stage"
            onClick={() => props.actions.stage(props.change.path)}
          >
            <Plus />
          </IconButton>
        </Show>
      </span>
      <span
        class={[
          "w-4 shrink-0 text-center font-mono text-xs",
          statusColor(letter()),
        ]}
      >
        {letter()}
      </span>
    </li>
  );
}
