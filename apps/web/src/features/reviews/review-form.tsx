import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  FileDiff,
  GitBranch,
  GitCommitHorizontal,
  GitCompareArrows,
} from "lucide-react";
import type { CommitSummary } from "@plugins/files/contract";
import type { ProjectBranches } from "@plugins/projects/contract";
import type { TargetInput } from "@plugins/reviews/contract";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

export type Step = "summary" | "base" | "commit" | "from" | "to";
type Commits = {
  list: readonly CommitSummary[] | undefined;
  error: string | undefined;
  more: boolean;
  loadMore: () => void;
};

/** A commit's label from the loaded list, or the ref as typed. */
function commitLabel(commits: Commits, ref: string) {
  const found = commits.list?.find((c) => c.hash === ref || c.short === ref);
  return found ? `${found.short} ${found.subject}` : ref;
}
const shortRef = (commits: Commits, ref: string) =>
  commits.list?.find((c) => c.hash === ref)?.short ?? ref;

/**
 * What to review, the owner's instructions, the model, and whether the reviewer reports by itself. A summary step
 * with one row per target kind; each picker replaces it and comes back with Back, keeping everything chosen.
 */
export function ReviewForm({
  changes,
  commits,
  branches,
  base: defaultBase,
  initial,
  model,
  working,
  pending,
  error,
  mobile,
  onStepChange,
  step,
  onStart,
}: {
  /** How many files have uncommitted changes. */
  changes: number;
  commits: Commits;
  branches: { value: ProjectBranches | undefined; error: string | undefined };
  /** The base a branch review starts with. */
  base: string | undefined;
  initial: {
    target: TargetInput | undefined;
    instructions: string;
    autoReport: boolean;
  };
  /** The model and thinking picker. */
  model: ReactNode;
  /** The reviewed conversation is still working. */
  working: boolean;
  pending: boolean;
  error: string;
  /** On a phone, opening a step doesn't raise the keyboard. */
  mobile: boolean;
  step: Step;
  onStepChange: (step: Step) => void;
  onStart: (
    target: TargetInput,
    instructions: string,
    autoReport: boolean,
  ) => void;
}) {
  const [target, setTarget] = useState(initial.target);
  const [instructions, setInstructions] = useState(initial.instructions);
  const [autoReport, setAutoReport] = useState(initial.autoReport);
  const [base, setBase] = useState(
    initial.target?.kind === "branch" ? initial.target.base : defaultBase,
  );
  const [from, setFrom] = useState<string>();
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (step !== "summary" && !mobile) search.current?.focus();
  }, [step, mobile]);
  const back = () => onStepChange("summary");
  const choose = (next: TargetInput) => {
    setTarget(next);
    back();
  };

  if (step !== "summary") {
    const title =
      step === "base"
        ? "Base branch"
        : step === "commit"
          ? "Commit"
          : step === "from"
            ? "First commit"
            : "Last commit";
    // To lists only commits from the first one up: the log is newest first.
    const fromIndex = commits.list?.findIndex((c) => c.hash === from) ?? -1;
    const listed =
      step === "to" && fromIndex >= 0
        ? commits.list?.slice(0, fromIndex + 1)
        : commits.list;
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center gap-2 px-2 pt-2 pb-1 text-sm font-medium">
          <Button
            variant="ghost"
            size="icon-sm"
            className="pointer-coarse:size-11"
            aria-label="Back to review"
            onClick={back}
          >
            <ArrowLeft />
          </Button>
          {title}
        </div>
        {step === "base" ? (
          branches.error ? (
            <p role="alert" className="p-4 text-destructive">
              {branches.error}
            </p>
          ) : !branches.value ? (
            <p role="status" className="flex items-center gap-2 p-4">
              <Spinner /> Loading Git branches…
            </p>
          ) : (
            <Command label="Base branch" className="min-h-0 flex-1">
              <SearchInput
                inputRef={search}
                placeholder="Search Git branches…"
              />
              <CommandList className="max-h-none min-h-0 flex-1 overscroll-contain md:max-h-72">
                <CommandEmpty>No matches.</CommandEmpty>
                {[
                  { heading: "Local", names: branches.value.local },
                  { heading: "Remote", names: branches.value.remote },
                ].map(
                  ({ heading, names }) =>
                    names.length > 0 && (
                      <CommandGroup key={heading} heading={heading}>
                        {names.map((name) => (
                          <CommandItem
                            key={name}
                            value={name}
                            className="pointer-coarse:min-h-11"
                            data-checked={
                              target?.kind === "branch" && name === base
                            }
                            onSelect={() => {
                              setBase(name);
                              choose({ kind: "branch", base: name });
                            }}
                          >
                            <GitBranch />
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
          )
        ) : commits.error ? (
          <p role="alert" className="p-4 text-destructive">
            {commits.error}
          </p>
        ) : !listed ? (
          <p role="status" className="flex items-center gap-2 p-4">
            <Spinner /> Loading commits…
          </p>
        ) : (
          <Command label={title} className="min-h-0 flex-1">
            <SearchInput inputRef={search} placeholder="Search commits…" />
            <CommandList className="max-h-none min-h-0 flex-1 overscroll-contain md:max-h-72">
              <CommandEmpty>No matches.</CommandEmpty>
              <CommandGroup>
                {listed.map((commit) => (
                  <CommandItem
                    key={commit.hash}
                    value={`${commit.short} ${commit.subject}`}
                    className="pointer-coarse:min-h-11"
                    onSelect={() => {
                      if (step === "commit")
                        choose({ kind: "commit", ref: commit.hash });
                      else if (step === "from") {
                        setFrom(commit.hash);
                        onStepChange("to");
                      } else if (from)
                        choose({
                          kind: "range",
                          from,
                          ...(commit.hash === commits.list?.[0]?.hash
                            ? {}
                            : { to: commit.hash }),
                        });
                    }}
                  >
                    <GitCommitHorizontal />
                    <span className="font-mono text-xs text-muted-foreground">
                      {commit.short}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      {commit.subject}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
              {step !== "to" && commits.more && (
                <Button
                  variant="ghost"
                  className="w-full pointer-coarse:min-h-11"
                  onClick={commits.loadMore}
                >
                  Load more
                </Button>
              )}
            </CommandList>
          </Command>
        )}
      </div>
    );
  }

  const rows: {
    key: TargetInput["kind"];
    icon: ReactNode;
    label: string;
    detail: string;
    disabled?: boolean;
    select: () => void;
  }[] = [
    {
      key: "uncommitted",
      icon: <FileDiff />,
      label: "Uncommitted changes",
      detail: changes
        ? `${changes} ${changes === 1 ? "file" : "files"}`
        : "No changes",
      disabled: changes === 0,
      select: () => setTarget({ kind: "uncommitted" }),
    },
    {
      key: "branch",
      icon: <GitBranch />,
      label: "Branch",
      detail: base ? `against ${base}` : "Choose a base",
      select: () => onStepChange("base"),
    },
    {
      key: "commit",
      icon: <GitCommitHorizontal />,
      label: "Commit",
      detail:
        target?.kind === "commit"
          ? commitLabel(commits, target.ref)
          : "Choose a commit",
      select: () => onStepChange("commit"),
    },
    {
      key: "range",
      icon: <GitCompareArrows />,
      label: "Range",
      detail:
        target?.kind === "range"
          ? `${shortRef(commits, target.from)}..${target.to ? shortRef(commits, target.to) : "HEAD"}`
          : "Choose commits",
      select: () => onStepChange("from"),
    },
  ];
  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        if (target && !pending) onStart(target, instructions, autoReport);
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 pb-4">
        <fieldset className="grid gap-0.5">
          <legend className="mb-1 text-sm text-muted-foreground">
            What to review
          </legend>
          {rows.map((row) => (
            <Button
              key={row.key}
              type="button"
              variant="ghost"
              className="h-auto min-h-11 w-full justify-start gap-3 py-2"
              aria-pressed={target?.kind === row.key}
              disabled={row.disabled}
              onClick={row.select}
            >
              {row.icon}
              <span className="flex min-w-0 flex-1 flex-col items-start text-start">
                <span>{row.label}</span>
                <span className="w-full truncate text-xs font-normal text-muted-foreground">
                  {row.detail}
                </span>
              </span>
              {target?.kind === row.key ? (
                <Check aria-label="Selected" />
              ) : (
                row.key !== "uncommitted" && <ChevronRight />
              )}
            </Button>
          ))}
        </fieldset>
        <div className="grid gap-2">
          <Label htmlFor="review-instructions">
            Instructions for this review
          </Label>
          <Textarea
            id="review-instructions"
            className="min-h-20 text-base"
            placeholder="Optional: what to pay attention to"
            value={instructions}
            onChange={(event) => setInstructions(event.target.value)}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-medium">Model</span>
          {model}
        </div>
        <Label className="flex min-h-11 items-center justify-between gap-3 font-normal">
          Report back when done
          <Switch checked={autoReport} onCheckedChange={setAutoReport} />
        </Label>
        {working && (
          <p role="status" className="text-sm text-muted-foreground">
            Alex is still working here. The review sees the folder as it is when
            it reads it.
          </p>
        )}
      </div>
      <div className="flex flex-col gap-2 border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button
          type="submit"
          className="min-h-11"
          disabled={!target || pending}
          aria-busy={pending}
        >
          {pending && <Spinner />}
          Start review
        </Button>
      </div>
    </form>
  );
}

function SearchInput({
  inputRef,
  placeholder,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  placeholder: string;
}) {
  return (
    <CommandInput
      ref={inputRef}
      placeholder={placeholder}
      aria-label={placeholder.replace("…", "")}
      className="text-base"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      enterKeyHint="search"
    />
  );
}
