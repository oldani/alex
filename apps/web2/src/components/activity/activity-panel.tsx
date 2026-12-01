import { AppStateContext } from "@/state/app-state";
import { Activity, X } from "@lucide/solid";
import { createMemo, For, Show, useContext } from "solid-js";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import {
  createViewStack,
  ViewPage,
  ViewStack,
} from "@/components/ui/view-stack";
import { ConversationContext } from "@/state/conversation";
import { toolInfo } from "@/state/tool-info";
import type { ToolItem } from "@/state/transcript";
import { ToolDetails } from "./tool-details";
import { ToolRow } from "./tool-row";

/**
 * The open conversation's tool calls, one line each, with a call's details stacked over the list. Opened from a
 * call in the transcript, it shows that call first; Back lists them all.
 */
export function ActivityPanel(props: { call: string | undefined }) {
  const conversation = useContext(ConversationContext);
  const { panel: rightPanel } = useContext(AppStateContext);
  const tools = createMemo(() =>
    conversation
      .items()
      .flatMap((item) => (item.kind === "tool" ? [item] : [])),
  );
  const byCall = createMemo(
    () => new Map(tools().map((item) => [item.call.id, item] as const)),
  );
  const opener = (call: string) => `[data-call="${call}"]`;
  // The call shown lives in the right column's state, so a reload or Back shows it again.
  const stack = createViewStack<string>({
    views: {
      get: () => (props.call ? [props.call] : []),
      set: (views) => {
        const call = views.at(-1);
        rightPanel.replace({ kind: "activity", ...(call ? { call } : {}) });
      },
    },
    opener,
  });
  const open = (call: string) => stack.open(call, opener(call));
  return (
    <ViewStack
      stack={stack}
      class="flex-1"
      onClose={() => rightPanel.close()}
      closeLabel="Close activity"
      root={
        <>
          <div class="flex h-12 shrink-0 items-center gap-2 border-b border-border ps-4 pe-3">
            <h2 class="text-sm font-medium text-foreground">Activity</h2>
            <Show when={tools().length}>
              <Badge>{tools().length}</Badge>
            </Show>
            <span class="flex-1" />
            <IconButton
              label="Close activity"
              size="sm"
              onClick={() => rightPanel.close()}
            >
              <X />
            </IconButton>
          </div>
          <div
            data-view-scroll=""
            class="flex min-h-0 flex-1 flex-col overflow-auto overscroll-contain p-2"
          >
            <ol aria-label="Tool calls" class="flex flex-col gap-px">
              <For
                each={tools()}
                keyed={(item) => item.call.id}
                fallback={
                  <EmptyState
                    icon={<Activity />}
                    title="No activity yet"
                    description="Tool calls show here as Alex works."
                  />
                }
              >
                {(item) => (
                  <li>
                    <ToolRow item={item()} onOpen={open} />
                  </li>
                )}
              </For>
            </ol>
          </div>
        </>
      }
    >
      {(call) => (
        <Show
          when={byCall().get(call)}
          fallback={
            <ViewPage title="Tool call" mono={false}>
              <p class="p-3 text-xs text-muted-foreground">
                This call isn't in the loaded part of the conversation.
              </p>
            </ViewPage>
          }
        >
          {(item) => <CallPage item={item()} />}
        </Show>
      )}
    </ViewStack>
  );
}

function CallPage(props: { item: ToolItem }) {
  const info = createMemo(() => toolInfo(props.item));
  return (
    <ViewPage
      mono={false}
      title={
        <>
          <span class="font-medium">{info().name}</span>
          <Show when={info().subject}>
            <span class="ms-1.5 font-mono text-xs text-subtle-foreground">
              {info().subject}
            </span>
          </Show>
        </>
      }
    >
      <div
        data-view-scroll=""
        class="min-h-0 flex-1 overflow-auto overscroll-contain"
      >
        <ToolDetails item={props.item} />
      </div>
    </ViewPage>
  );
}
