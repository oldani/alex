import { useEffect, useRef, useState } from "react";
import { GitBranch, ListTree } from "lucide-react";
import type { Worktree } from "@plugins/worktrees/contract";
import { CopyPathButton } from "@/features/worktrees/copy-path-button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { ActiveConversation } from "@/features/conversations/use-active-conversation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { PanelButtons } from "@/features/files/panel-buttons";
import { ArtifactsButton } from "@/features/artifacts/artifacts-button";
import { ReviewsButton } from "@/features/reviews/reviews-button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export function ConversationHeader({
  active,
  worktree,
  sharedWorktree,
  isReview,
  preview,
  onManageWorktrees,
}: {
  active: ActiveConversation;
  /** The conversation's worktree, if it has or had one. */
  worktree: Worktree | undefined;
  /** The worktree is another conversation's (a review works in its parent's). */
  sharedWorktree: boolean;
  /** The conversation is a review: it has no reviews of its own. */
  isReview: boolean;
  /** A draft previewing its project's files. */
  preview: boolean;
  onManageWorktrees: () => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const cancelled = useRef(false);
  function commit() {
    if (cancelled.current) return;
    cancelled.current = true;
    if (title.trim() && title !== active.conversation?.title)
      active.rename(title);
    setRenaming(false);
  }
  useEffect(() => {
    if (renaming) {
      cancelled.current = false;
      input.current?.focus();
      input.current?.select();
    }
  }, [renaming]);
  if (!active.conversation)
    return (
      <>
        <span className="flex-1" />
        {preview && <PanelButtons />}
      </>
    );
  // Created by this page: its title and actions arrive with the server's row.
  if (active.starting)
    return (
      <div className="flex min-w-0 flex-1 items-center gap-2 px-3">
        <span className="truncate text-base">{active.conversation.title}</span>
        <Badge variant="secondary">Starting…</Badge>
      </div>
    );
  return (
    <>
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {renaming ? (
          <Input
            ref={input}
            aria-label="Conversation title"
            className="field-sizing-content w-auto max-w-full min-w-16 md:text-base"
            value={title}
            maxLength={200}
            onChange={(event) => setTitle(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                commit();
              } else if (event.key === "Escape") {
                event.preventDefault();
                cancelled.current = true;
                setRenaming(false);
              }
            }}
          />
        ) : (
          <Button
            className="min-w-0 shrink cursor-pointer justify-start truncate text-base text-foreground"
            variant="link"
            size="sm"
            title="Rename conversation"
            onClick={() => {
              setTitle(active.conversation?.title ?? "");
              setRenaming(true);
            }}
          >
            <span className="truncate">{active.conversation.title}</span>
          </Button>
        )}
        {active.conversation.projectMissing && (
          <span className="hidden text-xs text-muted-foreground md:inline">
            Project removed
          </span>
        )}
        {worktree && (
          <WorktreeChip
            worktree={worktree}
            shared={sharedWorktree}
            onManage={onManageWorktrees}
          />
        )}
      </div>
      <BranchesButton active={active} />
      {active.id && !active.starting && !isReview && (
        <ReviewsButton conversation={active.id} />
      )}
      <ArtifactsButton />
      <PanelButtons />
    </>
  );
}

/** Opens the tree picker; its badge counts the branches from two on. */
function BranchesButton({ active }: { active: ActiveConversation }) {
  const count = active.branches?.branches.length ?? 1;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="relative aria-expanded:bg-muted max-md:size-11"
            aria-label={count >= 2 ? `Branches, ${count}` : "Branches"}
            aria-expanded={active.treeOpen}
            onClick={active.openTree}
          />
        }
      >
        <ListTree className="size-4.5" />
        {count >= 2 && (
          <span
            aria-hidden
            className="pointer-events-none absolute -end-1 -top-1 min-w-4 rounded-full bg-primary px-1 text-center text-[10px] leading-4 font-medium text-primary-foreground tabular-nums ring-2 ring-background max-md:end-0 max-md:top-0"
          >
            {count > 99 ? "99+" : count}
          </span>
        )}
      </TooltipTrigger>
      <TooltipContent>Branches</TooltipContent>
    </Tooltip>
  );
}

/** The conversation's git worktree: its git branch, or why it is gone; its popover has the path. */
function WorktreeChip({
  worktree,
  shared,
  onManage,
}: {
  worktree: Worktree;
  shared: boolean;
  onManage: () => void;
}) {
  const [open, setOpen] = useState(false);
  const gone =
    worktree.state === "removed"
      ? "Worktree removed"
      : worktree.missing
        ? "Worktree folder not found"
        : "";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="max-w-48 min-w-0 shrink text-muted-foreground"
            aria-label={
              gone
                ? `${gone}, git branch ${worktree.branch}`
                : `Worktree on git branch ${worktree.branch}`
            }
          />
        }
      >
        <GitBranch className="size-4.5" data-icon="inline-start" />
        <span className="truncate">{gone || worktree.branch}</span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)]">
        <div className="flex flex-col gap-1">
          <p className="font-medium">
            {gone ||
              (shared
                ? "This conversation works in another conversation's worktree"
                : "This conversation works in its own worktree")}
          </p>
          <p className="text-muted-foreground">
            Git branch <code>{worktree.branch}</code>, from{" "}
            <code>{worktree.base}</code>
          </p>
          <p className="break-all text-muted-foreground">
            {worktree.displayPath}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!gone && <CopyPathButton path={worktree.path} />}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setOpen(false);
              onManage();
            }}
          >
            Manage worktrees
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
