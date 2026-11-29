import {
  Archive,
  ArchiveRestore,
  Ellipsis,
  GitBranch,
  ListTree,
  Pencil,
  ScanSearch,
  Shapes,
} from "@lucide/solid";
import { createSignal, Show, useContext } from "solid-js";
import { Button, buttonClass } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { LayoutContext } from "@/components/layout/layout-context";
import { AppStateContext } from "@/state/app-state";
import { ConversationContext } from "@/state/conversation";
import { CopyButton } from "./copy-button";

/** The title; press it, or Rename, to edit it in place. Enter saves, Esc cancels, leaving saves. */
function Title(props: {
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
}) {
  const conversation = useContext(ConversationContext);
  const current = () =>
    conversation.row()?.title ?? conversation.chat.meta()?.title ?? "";
  // Starts from the title each time editing begins.
  const [title, setTitle] = createSignal(() =>
    props.editing ? current() : "",
  );
  let done = false;
  const editing = () => props.editing;
  const setEditing = (value: boolean) => {
    if (value) done = false;
    props.onEditingChange(value);
  };
  const commit = () => {
    if (done) return;
    done = true;
    const next = title().trim();
    if (next && next !== current()) void conversation.rename(next);
    setEditing(false);
  };
  return (
    <Show
      when={editing()}
      fallback={
        <button
          type="button"
          title="Rename conversation"
          onClick={() => setEditing(true)}
          class="min-w-0 cursor-default truncate rounded-xl px-1 text-sm text-subtle-foreground outline-none transition-hover hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30 max-md:hidden"
        >
          {current()}
        </button>
      }
    >
      <Input
        aria-label="Conversation title"
        ref={(element: HTMLInputElement) =>
          queueMicrotask(() => {
            element.focus();
            element.select();
          })
        }
        maxlength={160}
        value={title()}
        onValueChange={(value: string) => setTitle(value)}
        onBlur={commit}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            done = true;
            setEditing(false);
          }
        }}
        class="h-7 max-w-80 min-w-24"
      />
    </Show>
  );
}

/** The conversation's worktree: its git branch, or why it's gone, with its path and a way to manage it. */
function WorktreeChip() {
  const state = useContext(AppStateContext);
  const conversation = useContext(ConversationContext);
  return (
    <Show when={conversation.worktree()}>
      {(worktree) => {
        const gone = () =>
          worktree().state === "removed"
            ? "Worktree removed"
            : worktree().missing
              ? "Worktree folder not found"
              : "";
        return (
          <Popover>
            <PopoverTrigger
              aria-label={
                gone()
                  ? `${gone()}, git branch ${worktree().branch}`
                  : `Worktree on git branch ${worktree().branch}`
              }
              class={[
                buttonClass({
                  variant: "ghost",
                  size: "sm",
                  iconSide: "start",
                }),
                "max-w-48 min-w-0 shrink font-normal text-muted-foreground",
              ]}
            >
              <GitBranch size={16} strokeWidth={2} absoluteStrokeWidth />
              <span class="truncate font-mono text-xs">
                {gone() || worktree().branch}
              </span>
            </PopoverTrigger>
            <PopoverContent align="start" class="flex w-80 flex-col gap-2 p-4">
              <PopoverTitle class="text-base leading-none font-medium">
                {gone() || "This conversation works in its own worktree"}
              </PopoverTitle>
              <p class="text-xs text-muted-foreground">
                Git branch{" "}
                <span class="font-mono text-subtle-foreground">
                  {worktree().branch}
                </span>
                , from{" "}
                <span class="font-mono text-subtle-foreground">
                  {worktree().base}
                </span>
              </p>
              <p class="flex items-center gap-1 font-mono text-xs break-all text-subtle-foreground">
                <span class="min-w-0 flex-1">{worktree().displayPath}</span>
                <Show when={!gone()}>
                  <CopyButton text={worktree().path} label="Copy path" />
                </Show>
              </p>
              <Button
                size="sm"
                class="self-start"
                onClick={() => state.dialogs.openSettings("worktrees")}
              >
                Manage worktrees
              </Button>
            </PopoverContent>
          </Popover>
        );
      }}
    </Show>
  );
}

/** A count on an icon button's corner, like the phone's change count. */
function Count(props: { value: number }) {
  return (
    <span
      aria-hidden="true"
      class="pointer-events-none absolute -top-0.5 -right-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 font-mono text-xs leading-none text-primary-foreground tabular-nums"
    >
      {props.value > 99 ? "99+" : props.value}
    </span>
  );
}

/** The top bar on `/c/:id`: the title (press to rename), the worktree, and the conversation's actions. */
export function ConversationHeader() {
  const state = useContext(AppStateContext);
  const conversation = useContext(ConversationContext);
  const [renaming, setRenaming] = createSignal(false);
  const layout = useContext(LayoutContext);
  const branches = () => conversation.chat.branches()?.branches.length ?? 1;
  const reviews = () => conversation.reviews()?.length ?? 0;
  const artifacts = () =>
    conversation.artifacts.list()?.filter((a) => !a.deleted).length ?? 0;
  return (
    <>
      <div class="flex min-w-0 flex-1 items-center gap-1">
        <Title editing={renaming()} onEditingChange={setRenaming} />
        <WorktreeChip />
      </div>
      <Show when={conversation.review() === null}>
        <span class="relative inline-flex">
          <IconButton
            label={reviews() ? `Reviews, ${reviews()}` : "Reviews"}
            onClick={() => layout.showAside({ kind: "reviews" })}
          >
            <ScanSearch />
          </IconButton>
          <Show when={reviews()}>
            <Count value={reviews()} />
          </Show>
        </span>
      </Show>
      <Show when={artifacts()}>
        <span class="relative inline-flex">
          <IconButton
            label={`Artifacts, ${artifacts()}`}
            onClick={() => layout.showAside({ kind: "artifacts" })}
          >
            <Shapes />
          </IconButton>
          <Count value={artifacts()} />
        </span>
      </Show>
      <span class="relative inline-flex">
        <IconButton
          label={branches() >= 2 ? `Branches, ${branches()}` : "Branches"}
          onClick={() => state.dialogs.openBranches()}
        >
          <ListTree />
        </IconButton>
        <Show when={branches() >= 2}>
          <Count value={branches()} />
        </Show>
      </span>
      <Menu
        onAction={(value) => {
          if (value === "rename") setRenaming(true);
          if (value === "settle")
            void conversation.setSettled(!conversation.settled());
        }}
      >
        <IconButton
          label="More actions"
          as={(props) => <MenuTrigger {...props} />}
        >
          <Ellipsis />
        </IconButton>
        <MenuContent align="end">
          <MenuItem value="rename">
            <Pencil class="text-muted-foreground" />
            Rename
          </MenuItem>
          <MenuItem value="settle">
            <Show
              when={conversation.settled()}
              fallback={
                <>
                  <Archive class="text-muted-foreground" />
                  Settle
                </>
              }
            >
              <ArchiveRestore class="text-muted-foreground" />
              Reopen
            </Show>
          </MenuItem>
        </MenuContent>
      </Menu>
    </>
  );
}
