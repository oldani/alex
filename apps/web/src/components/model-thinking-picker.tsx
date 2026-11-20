import { type RefObject, useRef, useState } from "react";
import { ChevronsUpDown } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useIsMobile } from "@/hooks/use-mobile";
import type { ModelInfo } from "@plugins/providers/contract";
import type { ModelSelection, ThinkingLevel } from "@plugins/settings/contract";
import {
  modelKey,
  pickable,
  selection,
} from "@/features/providers/model-selection";

const thinks = (model: ModelInfo) =>
  model.thinkingLevels.some((level) => level !== "off");
const keyOf = (model: ModelInfo) => modelKey(selection(model));

function matches(model: ModelInfo, query: string) {
  const text = `${model.providerName} ${model.name} ${model.id}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/** Groups models by provider, keeping the server's order (registry order, then name). */
function byProvider(models: readonly ModelInfo[]) {
  const groups = new Map<string, ModelInfo[]>();
  for (const model of models)
    groups.set(model.provider, [...(groups.get(model.provider) ?? []), model]);
  return [...groups.values()];
}

/**
 * One control for the model and its thinking level. On a desktop, ↑↓ walks models, ←→ sets the
 * highlighted model's own level, and ↵ uses both. On a phone it is a bottom sheet: tap a model,
 * tap a level, then confirm. Each model keeps its own level (`thinkingFor`).
 */
export function ModelThinkingPicker({
  models,
  value,
  thinking,
  thinkingFor,
  onChange,
  returnFocus,
  triggerRef,
  triggerClassName,
  label = "Model and thinking",
  placeholder = "Model",
  variant = "ghost",
  side = "top",
  align = "end",
}: {
  models: readonly ModelInfo[];
  value: ModelInfo | undefined;
  thinking: ThinkingLevel | null;
  thinkingFor: (model: ModelInfo) => ThinkingLevel;
  onChange: (model: ModelSelection, thinking?: ThinkingLevel) => void;
  returnFocus?: RefObject<HTMLElement | null>;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  triggerClassName?: string;
  label?: string;
  placeholder?: string;
  variant?: "ghost" | "outline";
  side?: "top" | "bottom";
  align?: "start" | "end";
}) {
  const mobile = useIsMobile();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeKey, setActiveKey] = useState("");
  // Levels changed while open, by model: dialing one model never changes another.
  const [drafts, setDrafts] = useState<Record<string, ThinkingLevel>>({});
  const listed = pickable(models, value);
  const results = query.trim()
    ? listed.filter((model) => matches(model, query.trim()))
    : listed;
  const current =
    results.find((model) => keyOf(model) === activeKey) ?? results[0];
  const levelOf = (model: ModelInfo) =>
    drafts[keyOf(model)] ??
    (value && keyOf(model) === keyOf(value) && thinking !== null
      ? thinking
      : thinkingFor(model));

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (!next) return;
    setQuery("");
    setDrafts({});
    setActiveKey(value ? keyOf(value) : "");
  }
  function setLevel(model: ModelInfo, level: ThinkingLevel) {
    setDrafts((d) => ({ ...d, [keyOf(model)]: level }));
  }
  function step(model: ModelInfo, delta: 1 | -1) {
    const levels = model.thinkingLevels;
    const next = levels[levels.indexOf(levelOf(model)) + delta];
    if (next && thinks(model)) setLevel(model, next);
  }
  function commit(model: ModelInfo, level = levelOf(model)) {
    onChange(selection(model), level);
    setOpen(false);
  }

  const trigger = (
    <Button
      ref={triggerRef}
      type="button"
      variant={variant}
      size="sm"
      className={cn(
        "min-w-0 max-w-full justify-between gap-1.5",
        triggerClassName,
      )}
    />
  );
  const shown = value && thinks(value) && thinking;
  const triggerLabel = value
    ? `${label}: ${value.name}${shown ? `, ${thinking}` : ""}`
    : label;
  const triggerContent = (
    <>
      <span className="truncate">{value?.name ?? placeholder}</span>
      {shown && (
        <span
          className={cn(
            "text-muted-foreground",
            thinking !== "off" && "capitalize",
          )}
        >
          {thinking === "off" ? "No thinking" : thinking}
        </span>
      )}
      <ChevronsUpDown
        data-icon="inline-end"
        className="size-4.5 text-muted-foreground"
      />
    </>
  );

  const picker = (listClass: string) => (
    <Command
      label={label}
      shouldFilter={false}
      value={current ? keyOf(current) : ""}
      onValueChange={setActiveKey}
      className="min-h-0 flex-1"
    >
      <CommandInput
        ref={input}
        placeholder="Search models"
        aria-label="Search models"
        value={query}
        onValueChange={setQuery}
        onKeyDown={(e) => {
          if (!current || (e.key !== "ArrowLeft" && e.key !== "ArrowRight"))
            return;
          e.preventDefault();
          step(current, e.key === "ArrowRight" ? 1 : -1);
        }}
      />
      <CommandList className={listClass}>
        <CommandEmpty>
          {listed.length
            ? "No models found. Try another search."
            : "No models enabled. Choose models in Settings → Providers."}
        </CommandEmpty>
        {byProvider(results).map((group) => (
          <CommandGroup
            key={group[0]?.provider}
            heading={group[0]?.providerName}
          >
            {group.map((model) => {
              const level = levelOf(model);
              const active = model === current;
              return (
                <CommandItem
                  key={keyOf(model)}
                  value={keyOf(model)}
                  data-checked={model === value}
                  className="pointer-coarse:min-h-11"
                  // On a phone a tap highlights, so the level can be set before confirming.
                  onSelect={() =>
                    mobile ? setActiveKey(keyOf(model)) : commit(model)
                  }
                >
                  <span className="min-w-0 flex-1 truncate">{model.name}</span>
                  {thinks(model) ? (
                    // The text sits on the bars' baseline, so label and meter read as one unit.
                    <span className="flex items-end gap-2">
                      <span
                        className={cn(
                          "text-[11px] leading-none capitalize",
                          !active && "text-muted-foreground",
                        )}
                      >
                        {level}
                      </span>
                      <Meter
                        model={model}
                        level={level}
                        active={active}
                        onPick={mobile ? undefined : (l) => commit(model, l)}
                      />
                    </span>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">
                      No thinking
                    </span>
                  )}
                </CommandItem>
              );
            })}
          </CommandGroup>
        ))}
      </CommandList>
    </Command>
  );

  if (mobile) {
    const level = current ? levelOf(current) : null;
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetTrigger render={trigger} aria-label={triggerLabel}>
          {triggerContent}
        </SheetTrigger>
        <SheetContent
          side="bottom"
          showCloseButton={false}
          // Don't raise the on-screen keyboard over the list; search is a tap away.
          initialFocus={false}
          finalFocus={false}
          className="max-h-[85dvh] gap-0"
        >
          <SheetTitle className="px-4 pt-4 pb-2 text-sm">{label}</SheetTitle>
          {picker("max-h-none")}
          {current && (
            <div className="flex flex-col gap-3 border-t p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
              {thinks(current) ? (
                <ToggleGroup
                  aria-label={`Thinking for ${current.name}`}
                  value={level ? [level] : []}
                  onValueChange={([next]) => {
                    const picked = current.thinkingLevels.find(
                      (l) => l === next,
                    );
                    if (picked) setLevel(current, picked);
                  }}
                  variant="outline"
                  spacing={0}
                  className="w-full"
                >
                  {current.thinkingLevels.map((l) => (
                    <ToggleGroupItem
                      key={l}
                      value={l}
                      className="h-10 flex-1 text-xs capitalize"
                    >
                      {l}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              ) : (
                <p className="py-1.5 text-center text-xs text-muted-foreground">
                  {current.name} answers without thinking
                </p>
              )}
              <Button
                type="button"
                size="lg"
                className="h-11 w-full text-sm"
                onClick={() => commit(current)}
              >
                {current.name}
                {thinks(current) && level && (
                  <>
                    {" · "}
                    <span className="capitalize">{level}</span>
                  </>
                )}
              </Button>
            </div>
          )}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger render={trigger} aria-label={triggerLabel}>
        {triggerContent}
      </PopoverTrigger>
      <PopoverContent
        side={side}
        align={align}
        // A touch open (a tablet) shouldn't raise the on-screen keyboard over the list.
        initialFocus={(type) => (type === "touch" ? false : input.current)}
        {...(returnFocus ? { finalFocus: returnFocus } : {})}
        className="w-80 max-w-[calc(100vw-1rem)] gap-0 p-0"
      >
        {picker("max-h-[min(18rem,calc(var(--available-height)-5.5rem))]")}
        <div
          data-key-hints
          className="flex items-center gap-3 border-t px-2.5 py-2 text-[11px] text-muted-foreground"
        >
          {[
            ["↑↓", "Model"],
            ["←→", "Thinking"],
            ["↵", "Use both"],
          ].map(([keys, hint]) => (
            <span key={hint} className="flex items-center gap-1.5">
              <Kbd>{keys}</Kbd>
              {hint}
            </span>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Bars that grow with depth. With a mouse, clicking a bar uses the model at that level. */
function Meter({
  model,
  level,
  active,
  onPick,
}: {
  model: ModelInfo;
  level: ThinkingLevel;
  active: boolean;
  onPick: ((level: ThinkingLevel) => void) | undefined;
}) {
  const at = model.thinkingLevels.indexOf(level);
  return (
    <span className="flex items-end">
      {model.thinkingLevels.map((l, i) => (
        <button
          key={l}
          type="button"
          tabIndex={-1}
          title={l}
          aria-label={`${model.name}, ${l}`}
          disabled={!onPick}
          onClick={(e) => {
            e.stopPropagation();
            onPick?.(l);
          }}
          className="group/bar flex w-1.5 items-end justify-center disabled:pointer-events-none"
        >
          <span
            style={{ height: 5 + i * 2.5 }}
            className={cn(
              "w-1 transition-colors duration-150 ease-out group-hover/bar:bg-foreground/60",
              i <= at
                ? active
                  ? "bg-foreground"
                  : "bg-muted-foreground/70"
                : "bg-foreground/15",
            )}
          />
        </button>
      ))}
    </span>
  );
}
