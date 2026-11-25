import { useRef, useState } from "react";
import { Check, ChevronDown, Folder, GitFork } from "lucide-react";
import type { WorktreeDraft } from "@/features/worktrees/use-worktree-draft";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";

/**
 * Choose where the new conversation works: the project's checkout, or a new worktree. The worktree's base is the git
 * branch the composer shows; nothing is created until send.
 */
export function WorktreeChoice({ worktree }: { worktree: WorktreeDraft }) {
  const [open, setOpen] = useState(false);
  const folderRef = useRef<HTMLButtonElement>(null);
  const worktreeRef = useRef<HTMLButtonElement>(null);
  if (!worktree.available) return null;
  const Icon = worktree.enabled ? GitFork : Folder;
  const choose = (enabled: boolean) => {
    worktree.setEnabled(enabled);
    setOpen(false);
  };
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              variant="link"
              size="sm"
              className="min-w-0 max-w-full justify-start gap-1.5 px-1.5 text-muted-foreground pointer-coarse:min-h-11"
            />
          }
          aria-label="Choose a checkout"
        >
          <Icon data-icon="inline-start" />
          <span className="truncate">
            {worktree.enabled ? "New worktree" : "Current checkout"}
          </span>
          <ChevronDown data-icon="inline-end" />
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="start"
          sideOffset={6}
          className="w-[300px] max-w-[calc(100vw-1.5rem)] gap-0 rounded-xl p-0"
          initialFocus={worktree.enabled ? worktreeRef : folderRef}
        >
          <PopoverTitle className="sr-only">Choose a checkout</PopoverTitle>
          {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Delegate arrow keys from the focused checkout button. */}
          <fieldset
            aria-label="Checkout destinations"
            className="grid gap-0.5 p-1"
            onKeyDown={(event) => {
              if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
              event.preventDefault();
              (document.activeElement === folderRef.current
                ? worktreeRef
                : folderRef
              ).current?.focus();
            }}
          >
            <Button
              ref={folderRef}
              variant="ghost"
              className="h-auto w-full justify-start py-1.5 pointer-coarse:min-h-11"
              onClick={() => choose(false)}
            >
              <Folder data-icon="inline-start" />
              <span className="flex flex-1 flex-col text-start">
                Current checkout
                <span className="text-xs font-normal text-muted-foreground">
                  Work in the project folder
                </span>
              </span>
              {!worktree.enabled && <Check aria-label="Current selection" />}
            </Button>
            <Button
              ref={worktreeRef}
              variant="ghost"
              className="h-auto w-full justify-start py-1.5 pointer-coarse:min-h-11"
              onClick={() => choose(true)}
            >
              <GitFork data-icon="inline-start" />
              <span className="flex flex-1 flex-col text-start">
                New worktree
                <span className="text-xs font-normal text-muted-foreground">
                  Its own folder and git branch, from{" "}
                  <span className="font-mono">{worktree.base || "…"}</span>
                </span>
              </span>
              {worktree.enabled && <Check aria-label="Current selection" />}
            </Button>
          </fieldset>
        </PopoverContent>
      </Popover>
      {worktree.enabled && (
        <span className="px-1 text-xs">
          Creates <code className="break-all">{worktree.branch}</code> on send
        </span>
      )}
      {worktree.enabled && worktree.error && (
        <span role="alert" className="basis-full text-destructive">
          {worktree.error}
        </span>
      )}
    </div>
  );
}
