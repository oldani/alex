import { Check, ChevronsUpDown } from "@lucide/solid";
import type { ModelInfo } from "@plugins/providers/contract";
import type { ThinkingLevel } from "@plugins/settings/contract";
import { createMemo, createSignal, For, Show } from "solid-js";
import { Button, buttonClass } from "@/components/ui/button";
import {
  Listbox,
  ListboxGroup,
  ListboxGroupLabel,
  ListboxItem,
} from "@/components/ui/listbox";
import { Kbd } from "@/components/ui/kbd";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
  type PopoverController,
} from "@/components/ui/popover";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/components/ui/segmented-control";
import {
  sameModel,
  selectionOf,
  thinks,
  type ModelChoice,
} from "@/state/model-choice";

const keyOf = (info: ModelInfo) => `${info.provider}/${info.id}`;

/** "No thinking" when off; nothing for a model that can't think. */
export const levelText = (info: ModelInfo, level: ThinkingLevel | null) =>
  !thinks(info) || level === null
    ? ""
    : level === "off"
      ? "No thinking"
      : level;

/**
 * The model and thinking level, picked from a list grouped by provider: ↑/↓ move, ←/→ change the level, ↵ uses both.
 * On a phone it's a bottom sheet: tap a model, tap a level below, then press the button.
 */
export function ModelPicker(props: {
  models: ModelChoice;
  /** The name before the choice, like "Model: Claude Opus 5.5 high". */
  name?: string;
  placeholder?: string;
  side?: "top" | "bottom";
  class?: string;
  /** Opens it from elsewhere, like a shortcut. */
  controller?: PopoverController | undefined;
  /** Where focus goes once a model is chosen, like the message box; the trigger without it. */
  returnFocus?: () => HTMLElement | undefined;
}) {
  const [open, setOpen] = createSignal(false);
  const [highlight, setHighlight] = createSignal<string | null>(null);
  // Set by choosing, so focus goes back where the caller says; Esc and outside presses return it to the trigger.
  let committed = false;
  const [drafts, setDrafts] = createSignal<Record<string, ThinkingLevel>>({});

  const current = () => props.models.model();
  const listed = createMemo(() => {
    const now = current();
    return (props.models.models() ?? []).filter(
      (info) => info.enabled || (now && sameModel(info, selectionOf(now))),
    );
  });
  const groups = createMemo(() => {
    const byProvider = new Map<string, ModelInfo[]>();
    for (const info of listed())
      byProvider.set(info.providerName, [
        ...(byProvider.get(info.providerName) ?? []),
        info,
      ]);
    return [...byProvider].map(([name, models]) => ({ name, models }));
  });
  const levelOf = (info: ModelInfo): ThinkingLevel => {
    const draft = drafts()[keyOf(info)];
    return draft ?? props.models.levelFor(info);
  };
  const find = (key: string | null) =>
    listed().find((info) => keyOf(info) === key);
  /** `focusBack` false in the sheet, so the phone's keyboard doesn't rise. */
  const commit = (key: string, focusBack = true) => {
    const info = find(key);
    if (!info) return;
    props.models.choose(
      selectionOf(info),
      thinks(info) ? levelOf(info) : undefined,
    );
    committed = focusBack;
    setOpen(false);
  };
  const step = (direction: 1 | -1) => {
    const info = find(highlight());
    if (!info || !thinks(info)) return;
    const levels = info.thinkingLevels;
    const next = levels[levels.indexOf(levelOf(info)) + direction];
    if (next) setDrafts((all) => ({ ...all, [keyOf(info)]: next }));
  };
  const label = () => {
    const info = current();
    const name = props.name ?? "Model";
    if (!info) return `${name}: ${props.placeholder ?? "Choose a model"}`;
    const level = levelText(info, props.models.thinking());
    return `${name}: ${info.name}${level ? ` ${level}` : ""}`;
  };

  // On a phone the popover is a bottom sheet: a tap picks a model, the levels sit below, and a button uses both.
  const inSheet = (event: Event) =>
    !!(event.currentTarget as HTMLElement).closest("[data-presentation=sheet]");
  const picked = () => find(highlight());

  return (
    <Popover
      {...(props.controller ? { controller: props.controller } : {})}
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          committed = false;
          setDrafts({});
          const now = current();
          setHighlight(now ? keyOf(now) : (listed().map(keyOf)[0] ?? null));
        }
        setOpen(next);
      }}
    >
      <PopoverTrigger
        aria-label={label()}
        class={[
          buttonClass({ variant: "ghost" }),
          "h-8 max-w-full min-w-0 gap-1 rounded-xl ps-2.5 pe-2",
          props.class,
        ]}
      >
        <Show
          when={current()}
          fallback={<span>{props.placeholder ?? "Choose a model"}</span>}
        >
          {(info) => (
            <>
              <span class="truncate">{info().name}</span>
              <Show when={levelText(info(), props.models.thinking())}>
                {(text) => (
                  <span class="shrink-0 font-normal text-muted-foreground capitalize">
                    {text()}
                  </span>
                )}
              </Show>
            </>
          )}
        </Show>
        <ChevronsUpDown size={12} strokeWidth={2} class="shrink-0" />
      </PopoverTrigger>
      <PopoverContent
        side={props.side ?? "top"}
        align="end"
        finalFocus={() => (committed ? props.returnFocus?.() : null)}
        class="group/picker flex w-80 flex-col p-0"
      >
        <PopoverTitle class="sr-only">Model</PopoverTitle>
        <Show
          when={(props.models.models()?.length ?? 1) > 0}
          fallback={
            <div class="flex flex-col items-start gap-2 p-4 text-sm text-muted-foreground">
              Connect a provider in Settings.
              <Show when={props.models.openProviders}>
                {(openProviders) => (
                  <Button
                    size="sm"
                    onClick={() => {
                      setOpen(false);
                      openProviders()();
                    }}
                  >
                    Open Settings
                  </Button>
                )}
              </Show>
            </div>
          }
        >
          <Listbox
            aria-label="Model"
            activation="manual"
            loop={false}
            value={(() => {
              const now = current();
              return now ? keyOf(now) : null;
            })()}
            onHighlight={(value) => setHighlight(value)}
            onKeyDown={(event: KeyboardEvent) => {
              if (event.key === "Enter") {
                event.preventDefault();
                const key = highlight();
                if (key) commit(key);
                return;
              }
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight")
                return;
              event.preventDefault();
              step(event.key === "ArrowRight" ? 1 : -1);
            }}
            class="max-h-72 overflow-auto overscroll-contain p-1 outline-none group-data-[presentation=sheet]/picker:max-h-[60dvh]"
          >
            <For each={groups()} keyed={(group) => group.name}>
              {(group) => (
                <ListboxGroup>
                  <ListboxGroupLabel>{group().name}</ListboxGroupLabel>
                  <For each={group().models} keyed={keyOf}>
                    {(info) => (
                      <ListboxItem
                        value={keyOf(info())}
                        label={info().name}
                        onClick={(event: MouseEvent) => {
                          if (inSheet(event)) setHighlight(keyOf(info()));
                          else commit(keyOf(info()));
                        }}
                        class="group/model"
                      >
                        <span class="flex size-4 shrink-0 items-center justify-center">
                          <Show
                            when={(() => {
                              const now = current();
                              return now && keyOf(now) === keyOf(info());
                            })()}
                          >
                            <Check strokeWidth={2} />
                          </Show>
                        </span>
                        <span class="min-w-0 flex-1 truncate">
                          {info().name}
                        </span>
                        <Show
                          when={thinks(info())}
                          fallback={
                            <span class="text-xs text-muted-foreground">
                              No thinking
                            </span>
                          }
                        >
                          {/* Trimmed to its cap height and baseline, so the text ends where the bars do. */}
                          <span class="flex items-end gap-2">
                            <span class="text-xs leading-none text-muted-foreground capitalize [text-box:trim-both_cap_alphabetic]">
                              {levelText(info(), levelOf(info()))}
                            </span>
                            <Meter
                              levels={info().thinkingLevels}
                              level={levelOf(info())}
                              onPick={(level) =>
                                setDrafts((all) => ({
                                  ...all,
                                  [keyOf(info())]: level,
                                }))
                              }
                            />
                          </span>
                        </Show>
                      </ListboxItem>
                    )}
                  </For>
                </ListboxGroup>
              )}
            </For>
          </Listbox>
          <div class="hidden items-center gap-3 border-t border-border px-3 py-2 text-xs text-muted-foreground md:flex group-data-[presentation=sheet]/picker:hidden">
            <span class="flex items-center gap-1">
              <Kbd>↑↓</Kbd> Model
            </span>
            <span class="flex items-center gap-1">
              <Kbd>←→</Kbd> Thinking
            </span>
            <span class="flex items-center gap-1">
              <Kbd>↵</Kbd> Use both
            </span>
          </div>
          <Show when={picked()}>
            {(info) => (
              <div class="hidden flex-col gap-3 border-t border-border p-4 group-data-[presentation=sheet]/picker:flex">
                <Show
                  when={thinks(info())}
                  fallback={
                    <p class="py-1.5 text-center text-xs text-muted-foreground">
                      {info().name} answers without thinking
                    </p>
                  }
                >
                  <SegmentedControl
                    aria-label={`Thinking for ${info().name}`}
                    value={levelOf(info())}
                    onValueChange={(value) => {
                      const level = info().thinkingLevels.find(
                        (each) => each === value,
                      );
                      if (level)
                        setDrafts((all) => ({
                          ...all,
                          [keyOf(info())]: level,
                        }));
                    }}
                    class="w-full"
                  >
                    <For each={info().thinkingLevels}>
                      {(level) => (
                        <SegmentedControlItem
                          value={level}
                          class="flex-1 capitalize"
                        >
                          {level}
                        </SegmentedControlItem>
                      )}
                    </For>
                  </SegmentedControl>
                </Show>
                <Button
                  size="lg"
                  class="w-full"
                  onClick={() => commit(keyOf(info()), false)}
                >
                  {info().name}
                  <Show when={levelText(info(), levelOf(info()))}>
                    {(text) => <span class="capitalize">· {text()}</span>}
                  </Show>
                </Button>
              </div>
            )}
          </Show>
        </Show>
      </PopoverContent>
    </Popover>
  );
}

/** One bar per level, rising; bars at or below the level are lit. Presses pick a level. */
function Meter(props: {
  levels: readonly ThinkingLevel[];
  level: ThinkingLevel;
  onPick: (level: ThinkingLevel) => void;
}) {
  const at = () => props.levels.indexOf(props.level);
  const heights = ["h-1.5", "h-2", "h-2.5", "h-3", "h-3.5", "h-4", "h-4.5"];
  return (
    <span aria-hidden="true" class="flex h-4 items-end gap-0.5">
      <For each={props.levels} keyed={false}>
        {(level, index) => (
          <span
            class="flex h-4 items-end"
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
              props.onPick(level());
            }}
          >
            <span
              class={[
                "w-1 rounded-full",
                heights[index] ?? "h-4",
                index <= at()
                  ? "bg-muted-foreground group-data-highlighted/model:bg-foreground"
                  : "bg-faint",
              ]}
            />
          </span>
        )}
      </For>
    </span>
  );
}
