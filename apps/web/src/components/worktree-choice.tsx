import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Folder,
  GitBranch,
  GitFork,
} from "lucide-react";
import type { WorktreeDraft } from "@/features/worktrees/use-worktree-draft";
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

/** Choose a destination, then a base branch. Nothing is created until send. */
export function WorktreeChoice({ worktree }: { worktree: WorktreeDraft }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"destination" | "base">("destination");
  const folderRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open && (step === "destination" || worktree.branches))
      (step === "base" ? searchRef.current : folderRef.current)?.focus();
  }, [open, step, worktree.branches]);
  if (!worktree.available) return null;
  const Icon = worktree.enabled ? GitFork : Folder;
  const shownBranch = worktree.enabled
    ? worktree.base
    : worktree.branches?.current;
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
      <Popover
        open={open}
        onOpenChange={(value) => {
          setStep("destination");
          setOpen(value);
        }}
      >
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
            {shownBranch && (
              <span className="font-mono text-xs"> · {shownBranch}</span>
            )}
          </span>
          <ChevronDown data-icon="inline-end" />
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="start"
          sideOffset={6}
          className="w-[350px] max-w-[calc(100vw-1.5rem)] gap-0 rounded-xl p-0"
          initialFocus={folderRef}
        >
          <PopoverTitle className="sr-only">Choose a checkout</PopoverTitle>
          {step === "destination" ? (
            <fieldset
              aria-label="Checkout destinations"
              className="grid gap-0.5 p-1"
              onKeyDown={(event) => {
                if (event.key !== "ArrowDown" && event.key !== "ArrowUp")
                  return;
                const buttons = [
                  ...event.currentTarget.querySelectorAll("button"),
                ];
                const index = buttons.indexOf(
                  document.activeElement as HTMLButtonElement,
                );
                event.preventDefault();
                buttons[
                  (index +
                    (event.key === "ArrowDown" ? 1 : buttons.length - 1)) %
                    buttons.length
                ]?.focus();
              }}
            >
              <Button
                ref={folderRef}
                variant="ghost"
                className="w-full justify-start pointer-coarse:min-h-11"
                onClick={() => {
                  worktree.setEnabled(false);
                  setOpen(false);
                }}
              >
                <Folder data-icon="inline-start" />
                <span className="flex-1 text-start">Current checkout</span>
                <span className="max-w-32 truncate font-mono text-xs text-muted-foreground">
                  {worktree.branches?.current}
                </span>
                {!worktree.enabled && <Check aria-label="Current selection" />}
              </Button>
              <Button
                variant="ghost"
                className="w-full justify-start pointer-coarse:min-h-11"
                onClick={() => setStep("base")}
              >
                <GitFork data-icon="inline-start" />
                <span className="flex-1 text-start">New worktree</span>
                <ChevronRight data-icon="inline-end" />
              </Button>
            </fieldset>
          ) : (
            <>
              <div className="flex items-center gap-2 px-2 pt-2 text-xs font-medium">
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Back to destinations"
                  onClick={() => {
                    setStep("destination");
                  }}
                >
                  <ArrowLeft />
                </Button>
                Base branch
              </div>
              {worktree.branchesError ? (
                <p role="alert" className="p-4 text-destructive">
                  {worktree.branchesError}
                </p>
              ) : !worktree.branches ? (
                <p role="status" className="flex items-center gap-2 p-4">
                  <Spinner /> Loading Git branches…
                </p>
              ) : (
                <Command label="Base Git branch" className="rounded-xl">
                  <CommandInput
                    ref={searchRef}
                    placeholder="Search Git branches…"
                    aria-label="Search Git branches"
                    className="text-base"
                  />
                  <CommandList className="max-h-56">
                    <CommandEmpty>No matches.</CommandEmpty>
                    {[
                      { heading: "Local", names: worktree.branches.local },
                      { heading: "Remote", names: worktree.branches.remote },
                    ].map(
                      ({ heading, names }) =>
                        names.length > 0 && (
                          <CommandGroup key={heading} heading={heading}>
                            {names.map((name) => (
                              <CommandItem
                                key={name}
                                value={name}
                                data-checked={
                                  worktree.enabled && name === worktree.base
                                }
                                onSelect={() => {
                                  worktree.setBase(name);
                                  worktree.setEnabled(true);
                                  setOpen(false);
                                }}
                              >
                                <GitBranch />{" "}
                                <span className="min-w-0 flex-1 truncate font-mono">
                                  {name}
                                </span>
                              </CommandItem>
                            ))}
                          </CommandGroup>
                        ),
                    )}
                  </CommandList>
                </Command>
              )}
            </>
          )}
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
