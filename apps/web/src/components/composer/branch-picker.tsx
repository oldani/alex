import {
  Check,
  ChevronDown,
  CircleDashed,
  Folder,
  GitBranch,
} from "@lucide/solid";
import type { ProjectBranches } from "@plugins/projects/contract";
import { createSignal, For, Match, Show, Switch, useContext } from "solid-js";
import { buttonClass } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { AppDataContext } from "@/data/app-data";
import { errorText } from "@/lib/errors";
import { branchLabel, type GitBranchControl } from "@/state/git-branch-control";

const chip = `${buttonClass({ variant: "ghost", size: "sm", iconSide: "end" })} ps-2.5 pe-2 font-normal text-muted-foreground`;

/** The git branch under the composer: switches the checkout, picks a worktree's base, or shows it read-only. */
export function BranchPicker(props: { control: GitBranchControl }) {
  return (
    <Switch>
      <Match when={props.control.kind === "fixed" && props.control}>
        {(fixed) => (
          <span class="flex min-w-0 items-center gap-2">
            <span class="hidden truncate text-xs text-muted-foreground md:inline">
              {fixed().reason}
            </span>
            <span class="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-2xl px-2.5 text-sm text-muted-foreground">
              <Switch>
                <Match when={fixed().icon === "scratch"}>
                  <CircleDashed />
                </Match>
                <Match when={fixed().icon === "folder"}>
                  <Folder />
                </Match>
                <Match when={fixed().icon === "branch"}>
                  <GitBranch />
                </Match>
              </Switch>
              <span class={{ "font-mono text-xs": fixed().icon === "branch" }}>
                {fixed().label}
              </span>
            </span>
          </span>
        )}
      </Match>
      <Match when={props.control.kind !== "fixed" && props.control}>
        {(control) => (
          <Picker
            control={control() as Exclude<GitBranchControl, { kind: "fixed" }>}
          />
        )}
      </Match>
    </Switch>
  );
}

function Picker(props: {
  control: Exclude<GitBranchControl, { kind: "fixed" }>;
}) {
  const data = useContext(AppDataContext);
  const [open, setOpen] = createSignal(false);
  const [branches, setBranches] = createSignal<ProjectBranches>();
  const [loadError, setLoadError] = createSignal("");
  const [refusal, setRefusal] = createSignal("");
  let abort: AbortController | undefined;

  const name = () =>
    props.control.kind === "base"
      ? props.control.base
      : branchLabel(props.control.branch, props.control.head);
  const current = () =>
    props.control.kind === "base" ? props.control.base : props.control.branch;
  const load = async () => {
    abort?.abort();
    const controller = new AbortController();
    abort = controller;
    setLoadError("");
    try {
      const value = await data.projects.branches(
        props.control.project,
        controller.signal,
      );
      if (!controller.signal.aborted) setBranches(value);
    } catch (error) {
      if (!controller.signal.aborted) setLoadError(errorText(error));
    }
  };
  const pick = (value: string) => {
    const control = props.control;
    if (control.kind === "base") {
      control.setBase(value);
      setOpen(false);
      return;
    }
    setRefusal("");
    return control.switchBranch(value).then(
      () => setOpen(false),
      (error: unknown) => {
        setRefusal(errorText(error));
        throw error;
      },
    );
  };

  return (
    <span class="flex min-w-0 items-center justify-end gap-2">
      <Show when={props.control.kind === "base" && props.control.error}>
        {(error) => (
          <span role="alert" class="min-w-0 truncate text-xs text-destructive">
            {error()}
          </span>
        )}
      </Show>
      <Popover
        open={open()}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) {
            setRefusal("");
            void load();
          } else abort?.abort();
        }}
      >
        <PopoverTrigger
          aria-label={`${props.control.kind === "base" ? "Base branch" : "Branch"}: ${name()}`}
          class={[chip, "max-w-full min-w-0"]}
        >
          <GitBranch />
          <span class="truncate font-mono text-xs">
            {props.control.kind === "base" ? `from ${name()}` : name()}
          </span>
          <ChevronDown size={12} strokeWidth={2} class="shrink-0" />
        </PopoverTrigger>
        <PopoverContent align="end" class="flex w-72 flex-col p-0">
          <PopoverTitle class="sr-only">
            {props.control.kind === "base" ? "Base branch" : "Branch"}
          </PopoverTitle>
          <Command onAction={(value) => pick(value)} filter="contains">
            <CommandInput
              aria-label="Find a branch"
              placeholder="Find a branch"
              class="border-b border-border"
            />
            <div class="px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground">
              {props.control.kind === "base"
                ? "Start the worktree from"
                : "Branches"}
            </div>
            <Show when={refusal()}>
              <p role="alert" class="px-3 pb-1 text-xs text-destructive">
                {refusal()}
              </p>
            </Show>
            <Show
              when={branches()}
              fallback={
                <p class="flex items-center gap-2 px-3 py-3 text-xs text-muted-foreground">
                  <Show when={loadError()} fallback={<Spinner />}>
                    {loadError()}
                  </Show>
                </p>
              }
            >
              {(list) => (
                <>
                  <CommandEmpty>No branches match.</CommandEmpty>
                  <CommandList class="max-h-64">
                    <Group
                      label="Local"
                      names={list().local}
                      current={current()}
                      elsewhere={
                        props.control.kind === "switch" ? list().elsewhere : []
                      }
                    />
                    <Group
                      label="Remote"
                      names={list().remote}
                      current={current()}
                      elsewhere={[]}
                    />
                  </CommandList>
                </>
              )}
            </Show>
          </Command>
        </PopoverContent>
      </Popover>
    </span>
  );
}

function Group(props: {
  label: string;
  names: readonly string[];
  current: string | null;
  elsewhere: readonly string[];
}) {
  return (
    <Show when={props.names.length > 0}>
      <CommandGroup>
        <CommandGroupLabel>{props.label}</CommandGroupLabel>
        <For each={props.names}>
          {(branch) => (
            <CommandItem
              value={branch}
              label={branch}
              disabled={props.elsewhere.includes(branch)}
              title={
                props.elsewhere.includes(branch)
                  ? "Checked out in another worktree"
                  : undefined
              }
            >
              <GitBranch class="shrink-0 text-muted-foreground" />
              <span class="min-w-0 flex-1 truncate font-mono text-xs">
                {branch}
              </span>
              <Show when={branch === props.current}>
                <Check strokeWidth={2} class="shrink-0" />
              </Show>
            </CommandItem>
          )}
        </For>
      </CommandGroup>
    </Show>
  );
}
