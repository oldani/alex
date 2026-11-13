import { useEffect, useRef, useState } from "react";
import { Check, MoreHorizontal, RotateCcw } from "lucide-react";
import type { ActiveConversation } from "@/features/conversations/use-active-conversation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { FilesButton } from "@/features/files/files-button";
import { ShortcutKbd } from "@/features/shortcuts/shortcuts";

export function ConversationHeader({
  active,
  onDeleted,
  showThinking,
  toggleThinking,
  expandedTools,
  toggleTools,
}: {
  active: ActiveConversation;
  onDeleted: () => void;
  showThinking: boolean;
  toggleThinking: () => void;
  expandedTools: boolean;
  toggleTools: () => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (renaming) {
      input.current?.focus();
      input.current?.select();
    }
  }, [renaming]);
  if (!active.conversation) return <span className="flex-1" />;
  // Created by this page: its title and actions arrive with the server's row.
  if (active.starting)
    return (
      <div className="flex min-w-0 flex-1 items-center gap-2 px-3">
        <span className="truncate text-sm">{active.conversation.title}</span>
        <Badge variant="secondary">Starting…</Badge>
      </div>
    );
  return (
    <>
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {renaming ? (
          <form
            className="min-w-0 flex-1"
            onSubmit={(event) => {
              event.preventDefault();
              if (title.trim()) {
                active.rename(title);
                setRenaming(false);
              }
            }}
          >
            <Input
              ref={input}
              aria-label="Conversation title"
              value={title}
              maxLength={200}
              onChange={(event) => setTitle(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  setRenaming(false);
                }
              }}
            />
          </form>
        ) : (
          <Button
            className="min-w-0 shrink justify-start"
            variant="ghost"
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
        <Badge variant="secondary" className="hidden sm:inline-flex">
          {active.conversation.status}
        </Badge>
        {active.conversation.projectMissing && (
          <span className="hidden text-xs text-muted-foreground md:inline">
            Project removed
          </span>
        )}
      </div>
      <FilesButton id={active.conversation.id} />
      <Button
        size="sm"
        variant="outline"
        disabled={!!active.running}
        onClick={() => {
          active.settle();
        }}
      >
        {active.conversation.status === "settled" ? (
          <RotateCcw data-icon="inline-start" />
        ) : (
          <Check data-icon="inline-start" />
        )}
        <span className="hidden sm:inline">
          {active.conversation.status === "settled"
            ? "Reopen conversation"
            : "Settle conversation"}
        </span>
        <span className="sr-only sm:hidden">
          {active.conversation.status === "settled"
            ? "Reopen conversation"
            : "Settle conversation"}
        </span>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Conversation options"
            />
          }
        >
          <MoreHorizontal />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuGroup>
            <DropdownMenuItem
              onClick={() => {
                setTitle(active.conversation?.title ?? "");
                setRenaming(true);
              }}
            >
              Rename conversation
            </DropdownMenuItem>
            <DropdownMenuItem onClick={toggleThinking}>
              {showThinking ? "Collapse" : "Expand"} thinking{" "}
              <ShortcutKbd id="showThinking" />
            </DropdownMenuItem>
            <DropdownMenuItem onClick={toggleTools}>
              {expandedTools ? "Collapse" : "Expand"} tool output{" "}
              <ShortcutKbd id="tools" />
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onClick={() => setConfirm(true)}
            >
              Delete conversation
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog
        open={confirm}
        onOpenChange={(value) => {
          if (!deleting) setConfirm(value);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete conversation?</DialogTitle>
            <DialogDescription>
              This stops the run and removes its scratch folder, if any. Project
              files are kept. You can’t undo this.
            </DialogDescription>
          </DialogHeader>
          {active.error && (
            <p role="alert" className="text-sm text-destructive">
              {active.error}
            </p>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={deleting}
              onClick={() => setConfirm(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleting}
              onClick={() => {
                setDeleting(true);
                void active.remove().then((deleted) => {
                  setDeleting(false);
                  if (!deleted) return;
                  setConfirm(false);
                  onDeleted();
                });
              }}
            >
              {deleting ? "Deleting…" : "Delete conversation"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
