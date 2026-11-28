import { ChevronRight } from "@lucide/solid";
import type { ResourceSummary } from "@plugins/resources/contract";
import { createMemo, Errored, For, Loading, Show, useContext } from "solid-js";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { SectionLabel } from "@/components/ui/section-label";
import { AppStateContext } from "@/state/app-state";
import { ConversationContext } from "@/state/conversation";

const count = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

function summary(resources: ResourceSummary) {
  return [
    resources.contextFiles.length &&
      count(resources.contextFiles.length, "context file", "context files"),
    resources.skills.length &&
      count(resources.skills.length, "skill", "skills"),
    resources.templates.length &&
      count(resources.templates.length, "prompt", "prompts"),
  ]
    .filter(Boolean)
    .join(" · ");
}

function List(props: { label: string; items: readonly string[] }) {
  return (
    <Show when={props.items.length}>
      <div class="flex flex-col gap-1">
        <SectionLabel>{props.label}</SectionLabel>
        <ul class="flex flex-col gap-0.5">
          <For each={props.items}>
            {(item) => (
              <li class="truncate-start font-mono text-xs text-subtle-foreground">
                <bdi>{item}</bdi>
              </li>
            )}
          </For>
        </ul>
      </div>
    </Show>
  );
}

/** Like pi's startup header: what the conversation loads, above the start of its history. */
export function LoadedResources() {
  const state = useContext(AppStateContext);
  const conversation = useContext(ConversationContext);
  const resources = createMemo(() => {
    const id = conversation.id();
    return id
      ? state.data.resources.list({ conversation: id })
      : Promise.resolve(undefined);
  });
  return (
    <Errored fallback={() => null}>
      <Loading fallback={null}>
        <Show when={resources()}>
          {(loaded) => (
            <Show when={summary(loaded())}>
              <Collapsible>
                <CollapsibleTrigger class="group flex h-7 cursor-default items-center gap-1.5 rounded-xl px-2 text-xs text-muted-foreground outline-none transition-hover hover:bg-accent hover:text-accent-foreground focus-visible:ring-3 focus-visible:ring-ring/30">
                  <ChevronRight
                    size={12}
                    class="transition-[rotate] duration-200 ease-out group-data-open:rotate-90"
                  />
                  Loaded {summary(loaded())}
                </CollapsibleTrigger>
                <CollapsiblePanel>
                  <div class="ms-3.5 flex flex-col gap-3 border-s border-border py-1 ps-3">
                    <List
                      label="Context files"
                      items={loaded().contextFiles.map((f) => f.displayPath)}
                    />
                    <List
                      label="Skills"
                      items={loaded().skills.map((s) => s.name)}
                    />
                    <List
                      label="Prompts"
                      items={loaded().templates.map((t) => `/${t.name}`)}
                    />
                    <For each={loaded().diagnostics}>
                      {(problem) => (
                        <p class="text-xs text-destructive">
                          <span class="font-mono">{problem.path}</span>:{" "}
                          {problem.message}
                        </p>
                      )}
                    </For>
                  </div>
                </CollapsiblePanel>
              </Collapsible>
            </Show>
          )}
        </Show>
      </Loading>
    </Errored>
  );
}
