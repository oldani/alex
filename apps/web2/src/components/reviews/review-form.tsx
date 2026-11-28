import {
  Check,
  ChevronRight,
  FileDiff,
  GitBranch,
  GitCommitHorizontal,
  GitCompareArrows,
} from "@lucide/solid";
import { useNavigate } from "@solidjs/router";
import type { CommitSummary } from "@plugins/files/contract";
import type { TargetInput } from "@plugins/reviews/contract";
import type { ModelSelection, ThinkingLevel } from "@plugins/settings/contract";
import {
  action,
  createMemo,
  createOptimistic,
  createSignal,
  createStore,
  Errored,
  For,
  Loading,
  Show,
  useContext,
} from "solid-js";
import { ModelPicker } from "@/components/composer/model-picker";
import { Button, UnstyledButton } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Field, FieldLabel } from "@/components/ui/field";
import { SectionLabel } from "@/components/ui/section-label";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ViewPage, type ViewStackController } from "@/components/ui/view-stack";
import { errorText } from "@/lib/errors";
import { AppStateContext } from "@/state/app-state";
import { ConversationContext } from "@/state/conversation";
import {
  rememberedThinking,
  sameModel,
  selectionOf,
  type ModelChoice,
} from "@/state/model-choice";
import {
  defaultBase,
  defaultTarget,
  type ReviewRequest,
} from "@/state/review-form";
import { createReviewStart } from "@/state/review-start";

export type Step = "summary" | "base" | "commit" | "from" | "to";
const PAGE = 50;
const MOST = 200;

/**
 * A new review's choices, kept while its pickers are stacked over it. A new request (from `/review` or a Review
 * button) starts it over; a refused start keeps it as the owner left it, with the reason.
 */
export function createReviewForm(
  request: () => (ReviewRequest & { at: number }) | undefined,
  stack: ViewStackController<"new" | Exclude<Step, "summary">>,
) {
  const state = useContext(AppStateContext);
  const conversation = useContext(ConversationContext);
  const data = state.data;
  const navigate = useNavigate();
  // Watched while the panel is open: edits outside the agent's tool rounds count as uncommitted.
  const files = data.checkout.useFiles(() => {
    const id = conversation.id();
    return id ? { conversation: id, watch: true } : undefined;
  });
  const [form, setForm] = createStore(
    (draft: {
      chosen: TargetInput | undefined;
      instructions: string;
      autoReport: boolean;
      base: string | undefined;
      from: string | undefined;
      error: string;
    }) => {
      const value = request();
      draft.chosen = value?.target;
      draft.instructions = value?.instructions ?? "";
      draft.autoReport = false;
      draft.base =
        value?.target?.kind === "branch" ? value.target.base : undefined;
      draft.from = undefined;
      draft.error = "";
    },
    {
      chosen: undefined,
      instructions: "",
      autoReport: false,
      base: undefined,
      from: undefined,
      error: "",
    },
  );
  const [limit, setLimit] = createSignal(PAGE);
  const log = createMemo(() => files.log({ skip: 0, limit: limit() }));
  const projectId = () => conversation.chat.meta()?.projectId ?? undefined;
  const branches = createMemo(() => {
    const id = projectId();
    return id ? data.projects.branches(id) : Promise.resolve(undefined);
  });
  const base = () =>
    form.base ?? defaultBase(conversation.worktree()?.base, branches()?.local);
  const target = (): TargetInput | undefined =>
    form.chosen ??
    defaultTarget({
      changes: files.changes()?.length ?? 0,
      worktree: !!conversation.worktree(),
      branch: files.repo()?.branch,
      base: base(),
      latest: log().commits[0]?.hash,
    });

  const [picked, setPicked] = createSignal<
    { model: ModelSelection; thinking: ThinkingLevel } | undefined
  >(undefined);
  const wanted = () => {
    const meta = conversation.chat.meta();
    return (
      picked() ??
      state.memory.lastReviewModel() ??
      (meta ? { model: meta.model, thinking: meta.thinking } : undefined)
    );
  };
  const model = () => {
    const want = wanted()?.model;
    return want
      ? data.providers.models()?.find((info) => sameModel(info, want))
      : undefined;
  };
  const models: ModelChoice = {
    models: () => data.providers.models(),
    model,
    thinking: () => (model() ? (wanted()?.thinking ?? null) : null),
    levelFor: (info) => {
      const now = model();
      return now && sameModel(info, selectionOf(now)) && wanted()
        ? (wanted()?.thinking ?? "medium")
        : rememberedThinking(info, data.settings.values());
    },
    choose: (selection, level) => {
      const info = data.providers
        .models()
        ?.find((m) => sameModel(m, selection));
      setPicked({
        model: selection,
        thinking:
          level ??
          (info ? rememberedThinking(info, data.settings.values()) : "medium"),
      });
    },
    openProviders: () => state.dialogs.openSettings("providers"),
  };

  const startReview = createReviewStart(data);
  // Shown while the start runs; it reverts by itself when the action settles.
  const [pending, setPending] = createOptimistic(false);
  const start = action(function* () {
    const chosen = target();
    const parent = conversation.id();
    const want = wanted();
    if (!chosen || !parent || pending()) return;
    if (!want || !model()) {
      setForm((f) => {
        f.error = "Choose a model.";
      });
      return;
    }
    setPending(true);
    setForm((f) => {
      f.error = "";
    });
    const result: Awaited<ReturnType<typeof startReview>> = yield startReview({
      parent,
      target: chosen,
      instructions: form.instructions,
      autoReport: form.autoReport,
      model: want.model,
      thinking: want.thinking,
    });
    if (!result.ok) {
      setForm((f) => {
        f.error = result.message;
      });
      return;
    }
    state.memory.setLastReviewModel(want);
    stack.clear();
    navigate(`/c/${result.id}`);
  });

  return {
    form,
    setForm,
    files,
    log,
    more: () => limit() < MOST,
    loadMore: () => setLimit((value) => Math.min(MOST, value + PAGE)),
    branches,
    base,
    target,
    models,
    stack,
    start,
    pending,
    /** The folder is a git repository; reviews need one. Unknown while loading counts as one. */
    git: () => files.repo() !== null,
    choose(next: TargetInput) {
      setForm((f) => {
        f.chosen = next;
        f.error = "";
        if (next.kind === "branch") f.base = next.base;
      });
      stack.back();
    },
  };
}
export type ReviewForm = ReturnType<typeof createReviewForm>;

const commitLabel = (list: readonly CommitSummary[], ref: string) => {
  const found = list.find((c) => c.hash === ref || c.short === ref);
  return found ? `${found.short} ${found.subject}` : ref;
};
const shortRef = (list: readonly CommitSummary[], ref: string) =>
  list.find((c) => c.hash === ref)?.short ?? ref;

function TargetRows(props: { form: ReviewForm }) {
  const form = () => props.form;
  const target = () => form().target();
  const commits = () => form().log().commits;
  const changes = () => form().files.changes()?.length ?? 0;
  const rows = () => [
    {
      kind: "uncommitted" as const,
      icon: FileDiff,
      label: "Uncommitted changes",
      detail: changes()
        ? `${changes()} ${changes() === 1 ? "file" : "files"}`
        : "No changes",
      disabled: changes() === 0,
      select: () => form().choose({ kind: "uncommitted" }),
    },
    {
      kind: "branch" as const,
      icon: GitBranch,
      label: "Branch",
      detail: form().base() ? `against ${form().base()}` : "Choose a base",
      select: () => form().stack.open("base"),
    },
    {
      kind: "commit" as const,
      icon: GitCommitHorizontal,
      label: "Commit",
      detail:
        target()?.kind === "commit"
          ? commitLabel(commits(), (target() as { ref: string }).ref)
          : "Choose a commit",
      select: () => form().stack.open("commit"),
    },
    {
      kind: "range" as const,
      icon: GitCompareArrows,
      label: "Range",
      detail: (() => {
        const value = target();
        return value?.kind === "range"
          ? `${shortRef(commits(), value.from)}..${value.to ? shortRef(commits(), value.to) : "HEAD"}`
          : "Choose commits";
      })(),
      select: () => form().stack.open("from"),
    },
  ];
  return (
    <fieldset class="flex flex-col gap-px">
      <legend class="mb-1.5">
        <SectionLabel>What to review</SectionLabel>
      </legend>
      <For each={rows()} keyed={(row) => row.kind}>
        {(row) => (
          <UnstyledButton
            aria-pressed={target()?.kind === row().kind ? "true" : "false"}
            disabled={!!row().disabled}
            onClick={() => row().select()}
            class="flex w-full cursor-default items-center gap-3 rounded-xl px-2 py-2 text-start outline-none transition-hover hover:not-disabled:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/30 disabled:opacity-50 aria-pressed:bg-selection pointer-coarse:min-h-11"
          >
            {(() => {
              const Icon = row().icon;
              return <Icon class="shrink-0 text-muted-foreground" />;
            })()}
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="text-sm">{row().label}</span>
              <span class="truncate text-xs text-muted-foreground">
                {row().detail}
              </span>
            </span>
            <Show
              when={target()?.kind === row().kind}
              fallback={
                <Show when={row().kind !== "uncommitted"}>
                  <ChevronRight class="shrink-0 text-muted-foreground" />
                </Show>
              }
            >
              <Check class="shrink-0 text-link" aria-label="Selected" />
            </Show>
          </UnstyledButton>
        )}
      </For>
    </fieldset>
  );
}

/** The new review: what it covers, instructions, model, and whether the reviewer reports by itself. */
export function ReviewFormPage(props: { form: ReviewForm }) {
  const conversation = useContext(ConversationContext);
  const form = () => props.form;
  return (
    <ViewPage title="New review" mono={false}>
      <form
        class="flex min-h-0 flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          void form().start();
        }}
      >
        <div
          data-view-scroll=""
          class="flex min-h-0 flex-1 flex-col gap-5 overflow-auto overscroll-contain p-3"
        >
          <Errored
            fallback={(error) => (
              <p role="alert" class="text-sm text-destructive">
                {errorText(error())}
              </p>
            )}
          >
            <Loading
              fallback={
                <p
                  role="status"
                  class="flex items-center gap-2 text-sm text-muted-foreground"
                >
                  <Spinner />
                  Loading the folder's changes…
                </p>
              }
            >
              <TargetRows form={form()} />
            </Loading>
          </Errored>
          <Field class="flex flex-col gap-1.5">
            <FieldLabel>Instructions for this review</FieldLabel>
            <Textarea
              rows={3}
              autoResize
              placeholder="Optional: what to pay attention to"
              value={form().form.instructions}
              onValueChange={(value) =>
                form().setForm((f) => {
                  f.instructions = value;
                })
              }
              class="max-h-48 min-h-20"
            />
          </Field>
          <div class="flex items-center justify-between gap-2">
            <span class="text-sm font-medium">Model</span>
            <ModelPicker models={form().models} side="bottom" class="min-w-0" />
          </div>
          <label class="flex items-center justify-between gap-3 text-sm pointer-coarse:min-h-11">
            Report back when done
            <Switch
              aria-label="Report back when done"
              checked={form().form.autoReport}
              onCheckedChange={(checked) =>
                form().setForm((f) => {
                  f.autoReport = checked;
                })
              }
            />
          </label>
          <Show when={conversation.running()}>
            <p role="status" class="text-xs text-muted-foreground">
              Alex is still working here. The review sees the folder as it is
              when it reads it.
            </p>
          </Show>
        </div>
        <div class="flex flex-col gap-2 border-t border-border p-3 pb-safe">
          <Show when={form().form.error}>
            <p role="alert" class="text-xs text-destructive">
              {form().form.error}
            </p>
          </Show>
          <Button
            type="submit"
            variant="primary"
            disabled={form().pending()}
            aria-busy={form().pending() ? "true" : undefined}
          >
            <Show when={form().pending()}>
              <Spinner class="text-primary-foreground" />
            </Show>
            Start review
          </Button>
        </div>
      </form>
    </ViewPage>
  );
}

const titles = {
  base: "Base branch",
  commit: "Commit",
  from: "First commit",
  to: "Last commit",
} as const;

/** One picker over the form: a base branch, a commit, or a range's ends. */
export function TargetPicker(props: {
  form: ReviewForm;
  step: Exclude<Step, "summary">;
}) {
  const form = () => props.form;
  const commits = createMemo(() => {
    const list = form().log().commits;
    const from = form().form.from;
    const at = from ? list.findIndex((c) => c.hash === from) : -1;
    // The log is newest first: a range ends at or after its first commit.
    return props.step === "to" && at >= 0 ? list.slice(0, at + 1) : list;
  });
  const pick = (value: string) => {
    const f = form();
    if (props.step === "base") return f.choose({ kind: "branch", base: value });
    if (props.step === "commit")
      return f.choose({ kind: "commit", ref: value });
    if (props.step === "from") {
      f.setForm((draft) => {
        draft.from = value;
      });
      f.stack.back();
      f.stack.open("to");
      return;
    }
    const from = f.form.from;
    if (!from) return;
    f.stack.back();
    f.choose({
      kind: "range",
      from,
      ...(value === f.log().commits[0]?.hash ? {} : { to: value }),
    });
  };
  return (
    <ViewPage title={titles[props.step]} mono={false}>
      <Command
        onAction={(value) => pick(value)}
        class="flex min-h-0 flex-1 flex-col"
      >
        <div class="border-b border-border p-1">
          <CommandInput
            aria-label={
              props.step === "base" ? "Find a branch" : "Find a commit"
            }
            placeholder={
              props.step === "base" ? "Find a branch" : "Find a commit"
            }
            autocapitalize="off"
            spellcheck={false}
          />
        </div>
        <Errored
          fallback={(error) => (
            <p role="alert" class="p-4 text-sm text-destructive">
              {errorText(error())}
            </p>
          )}
        >
          <Loading
            fallback={
              <p
                role="status"
                class="flex items-center gap-2 p-4 text-sm text-muted-foreground"
              >
                <Spinner />
                Loading…
              </p>
            }
          >
            <CommandEmpty>No matches.</CommandEmpty>
            <CommandList data-view-scroll="" class="min-h-0 flex-1">
              <Show
                when={props.step === "base"}
                fallback={
                  <>
                    <For each={commits()} keyed={(c) => c.hash}>
                      {(commit) => (
                        <CommandItem
                          value={commit().hash}
                          label={`${commit().short} ${commit().subject}`}
                        >
                          <GitCommitHorizontal class="shrink-0 text-muted-foreground" />
                          <span class="font-mono text-xs text-muted-foreground">
                            {commit().short}
                          </span>
                          <span class="min-w-0 flex-1 truncate">
                            {commit().subject}
                          </span>
                        </CommandItem>
                      )}
                    </For>
                    <Show
                      when={
                        props.step !== "to" &&
                        form().log().more &&
                        form().more()
                      }
                    >
                      <Button
                        variant="ghost"
                        size="sm"
                        class="mx-auto mt-1 flex"
                        onClick={() => form().loadMore()}
                      >
                        Show older commits
                      </Button>
                    </Show>
                  </>
                }
              >
                <For
                  each={[
                    { label: "Local", names: form().branches()?.local ?? [] },
                    { label: "Remote", names: form().branches()?.remote ?? [] },
                  ].filter((group) => group.names.length)}
                  keyed={(group) => group.label}
                >
                  {(group) => (
                    <CommandGroup>
                      <CommandGroupLabel>{group().label}</CommandGroupLabel>
                      <For each={group().names}>
                        {(name) => (
                          <CommandItem value={name} label={name}>
                            <GitBranch class="shrink-0 text-muted-foreground" />
                            <span class="min-w-0 flex-1 truncate font-mono text-xs">
                              {name}
                            </span>
                          </CommandItem>
                        )}
                      </For>
                    </CommandGroup>
                  )}
                </For>
              </Show>
            </CommandList>
          </Loading>
        </Errored>
      </Command>
    </ViewPage>
  );
}
