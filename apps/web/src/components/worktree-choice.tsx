import { useState } from "react";
import type { WorktreeDraft } from "@/features/worktrees/use-worktree-draft";
import {
  Popover,
  PopoverContent,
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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Input } from "@/components/ui/input";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";

/**
 * Where a new conversation in a git project works: the project folder (the default), or a new git worktree on a
 * new git branch from a base the owner picks.
 */
export function WorktreeChoice({ worktree }: { worktree: WorktreeDraft }) {
  const [open, setOpen] = useState(false);
  if (!worktree.available) return null;
  return (
    <span className="flex flex-col items-center gap-1">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          className="cursor-pointer underline decoration-border underline-offset-4"
          aria-label="Choose where the conversation works"
        >
          {worktree.enabled
            ? `in a new worktree on ${worktree.branch.trim() || "a new git branch"}`
            : "in the project folder"}
        </PopoverTrigger>
        <PopoverContent
          align="center"
          className="w-80 max-w-[calc(100vw-2rem)]"
          initialFocus={true}
        >
          <FieldGroup className="gap-4">
            <RadioGroup
              aria-label="Where the conversation works"
              value={worktree.enabled ? "worktree" : "folder"}
              onValueChange={(value) =>
                worktree.setEnabled(value === "worktree")
              }
            >
              <Field orientation="horizontal">
                <RadioGroupItem value="folder" id="worktree-choice-folder" />
                <FieldLabel htmlFor="worktree-choice-folder">
                  Project folder
                </FieldLabel>
              </Field>
              <Field orientation="horizontal">
                <RadioGroupItem
                  value="worktree"
                  id="worktree-choice-worktree"
                />
                <FieldLabel htmlFor="worktree-choice-worktree">
                  New worktree
                </FieldLabel>
              </Field>
            </RadioGroup>
            {worktree.enabled && <WorktreeFields worktree={worktree} />}
          </FieldGroup>
        </PopoverContent>
      </Popover>
      {worktree.enabled && worktree.error && !open && (
        <span role="alert" className="text-destructive">
          {worktree.error}
        </span>
      )}
    </span>
  );
}

function WorktreeFields({ worktree }: { worktree: WorktreeDraft }) {
  const { branches } = worktree;
  return (
    <>
      <Field>
        <FieldLabel htmlFor="worktree-base">Based on</FieldLabel>
        {worktree.branchesError ? (
          <FieldError>{worktree.branchesError}</FieldError>
        ) : !branches ? (
          <p className="flex items-center gap-2 text-muted-foreground">
            <Spinner /> Loading git branches…
          </p>
        ) : (
          <Command
            label="Base git branch"
            className="rounded-xl border"
            {...(worktree.base
              ? { defaultValue: `base ${worktree.base}` }
              : {})}
          >
            <CommandInput
              className="text-base"
              id="worktree-base"
              placeholder="Search git branches…"
              aria-label="Search git branches"
            />
            <CommandList className="max-h-48">
              <CommandEmpty className="text-base">
                No git branches found.
              </CommandEmpty>
              {[
                { heading: "Local", names: branches.local },
                { heading: "Remote", names: branches.remote },
              ].map(
                ({ heading, names }) =>
                  names.length > 0 && (
                    <CommandGroup key={heading} heading={heading}>
                      {names.map((name) => (
                        <CommandItem
                          className="text-base"
                          key={name}
                          value={`base ${name}`}
                          data-checked={name === worktree.base}
                          onSelect={() => worktree.setBase(name)}
                        >
                          <span className="min-w-0 flex-1 truncate">
                            {name}
                            {name === worktree.base && (
                              <span className="sr-only"> (selected)</span>
                            )}
                          </span>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  ),
              )}
            </CommandList>
          </Command>
        )}
      </Field>
      <Field data-invalid={!!worktree.error || undefined}>
        <FieldLabel htmlFor="worktree-branch">New git branch</FieldLabel>
        <Input
          id="worktree-branch"
          value={worktree.branch}
          maxLength={200}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          aria-invalid={!!worktree.error || undefined}
          onChange={(event) => worktree.setBranch(event.target.value)}
        />
        {worktree.error && <FieldError>{worktree.error}</FieldError>}
      </Field>
    </>
  );
}
