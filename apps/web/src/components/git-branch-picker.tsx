import { useState } from "react";
import { GitBranch } from "lucide-react";
import type { GitBranchControl } from "@/features/projects/git-branch-control";
import { switchBranch } from "@/features/projects/commands";
import { useProjectBranches } from "@/features/projects/use-project-branches";
import { errorMessage } from "@/lib/api";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

const triggerClass =
  "ml-auto min-w-0 max-w-[45%] text-muted-foreground pointer-coarse:min-h-11";

/**
 * The composer's git branch: switches the project's checkout, picks a new worktree's base, or only shows the git
 * branch of a folder that can't switch (a worktree).
 */
export function GitBranchPicker({
  control,
  status,
  onSwitched,
}: {
  control: GitBranchControl;
  /** The folder's git branch (`null`: detached at `head`), and whether it has uncommitted changes. */
  status: { branch: string | null; head: string; dirty: boolean };
  /** After a switch: reads the folder's state again, so the label follows. */
  onSwitched: () => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  // Loaded at each opening; the last list stays shown until the new one answers.
  const git = useProjectBranches(
    open && control.kind !== "fixed" ? control.projectId : null,
  );
  const shown = status.branch ?? `Detached · ${status.head}`;
  if (control.kind === "fixed")
    return (
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="link"
              size="sm"
              className={triggerClass}
              aria-label={`Git branch ${shown} (read only)`}
            />
          }
        >
          <GitBranch className="size-4.5" data-icon="inline-start" />
          <span className="truncate">
            {shown}
            {status.dirty && " ●"}
          </span>
        </TooltipTrigger>
        <TooltipContent>{control.reason}</TooltipContent>
      </Tooltip>
    );
  const base = control.kind === "base";
  const busy = control.kind === "switch" ? control.busy : "";
  const selected = base ? control.base : status.branch;
  async function pick(name: string) {
    setError("");
    if (control.kind === "base") {
      control.setBase(name);
      setOpen(false);
      return;
    }
    if (name === status.branch || control.kind !== "switch") {
      setOpen(false);
      return;
    }
    setPending(name);
    try {
      await switchBranch(control.projectId, name);
      await onSwitched();
      setOpen(false);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setPending("");
    }
  }
  const elsewhere = new Set(git.branches?.elsewhere ?? []);
  return (
    <Popover
      open={open}
      onOpenChange={(value) => {
        // A switch in progress finishes before the list closes.
        if (pending) return;
        setError("");
        setOpen(value);
      }}
    >
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="link"
            size="sm"
            className={triggerClass}
            aria-label={
              base
                ? `Worktree base branch ${control.base}`
                : `Git branch ${shown}`
            }
          />
        }
      >
        <GitBranch className="size-4.5" data-icon="inline-start" />
        <span className="truncate">
          {base ? (
            <>
              from <span className="font-mono">{control.base}</span>
            </>
          ) : (
            <>
              {shown}
              {status.dirty && " ●"}
            </>
          )}
        </span>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={6}
        className="w-[350px] max-w-[calc(100vw-1.5rem)] gap-0 rounded-xl p-0"
      >
        <PopoverTitle className="px-3 pt-2.5 text-xs font-medium text-muted-foreground">
          {base ? "Start the worktree from" : "Switch the checkout to"}
        </PopoverTitle>
        {(busy || error) && (
          <p
            role={error ? "alert" : "status"}
            className={`px-3 pt-1.5 text-xs ${error ? "text-destructive" : "text-muted-foreground"}`}
          >
            {error || busy}
          </p>
        )}
        {git.error ? (
          <p role="alert" className="p-4 text-sm text-destructive">
            {git.error}
          </p>
        ) : !git.branches ? (
          <p role="status" className="flex items-center gap-2 p-4 text-sm">
            <Spinner /> Loading git branches…
          </p>
        ) : (
          <Command label="Git branches" className="rounded-xl">
            <CommandInput
              placeholder="Search git branches…"
              aria-label="Search git branches"
              className="text-base"
            />
            <CommandList className="max-h-56">
              <CommandEmpty>No matches.</CommandEmpty>
              {[
                { heading: "Local", names: git.branches.local },
                { heading: "Remote", names: git.branches.remote },
              ].map(
                ({ heading, names }) =>
                  names.length > 0 && (
                    <CommandGroup key={heading} heading={heading}>
                      {names.map((name) => {
                        // A git branch another worktree has can't be checked out here, but can be a base.
                        const taken = !base && elsewhere.has(name);
                        return (
                          <CommandItem
                            key={name}
                            value={name}
                            disabled={
                              (!!busy && name !== selected) ||
                              taken ||
                              (!!pending && name !== pending)
                            }
                            data-checked={name === selected}
                            onSelect={() => void pick(name)}
                          >
                            {pending === name ? <Spinner /> : <GitBranch />}
                            <span className="min-w-0 flex-1 truncate font-mono">
                              {name}
                            </span>
                            {taken && (
                              <span className="text-xs text-muted-foreground">
                                in a worktree
                              </span>
                            )}
                          </CommandItem>
                        );
                      })}
                    </CommandGroup>
                  ),
              )}
            </CommandList>
          </Command>
        )}
      </PopoverContent>
    </Popover>
  );
}
