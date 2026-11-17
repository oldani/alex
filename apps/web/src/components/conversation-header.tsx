import { useEffect, useRef, useState } from "react";
import { ListTree } from "lucide-react";
import type { ActiveConversation } from "@/features/conversations/use-active-conversation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { PanelButtons } from "@/features/files/panel-buttons";
import { ArtifactsButton } from "@/features/artifacts/artifacts-button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export function ConversationHeader({ active }: { active: ActiveConversation }) {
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
          <Input
            ref={input}
            aria-label="Conversation title"
            className="field-sizing-content w-auto max-w-full min-w-16"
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
            className="min-w-0 shrink cursor-pointer justify-start truncate text-foreground"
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
      </div>
      <BranchesButton active={active} />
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
        <ListTree />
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
