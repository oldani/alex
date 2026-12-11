import { ArrowDown, TriangleAlert } from "@lucide/solid";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Match,
  onSettled,
  Show,
  Switch,
  useContext,
} from "solid-js";
import { ToolRow } from "@/components/activity/tool-row";
import { ArtifactCard } from "@/components/artifacts/artifact-card";
import { Button } from "@/components/ui/button";
import {
  createScrollAreaController,
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaScrollToEnd,
  ScrollAreaViewport,
} from "@/components/ui/scroll-area";
import { Spinner } from "@/components/ui/spinner";
import type { RunFailure } from "@/data/conversation-view";
import { errorText } from "@/lib/errors";
import { AppStateContext } from "@/state/app-state";
import { ConversationContext } from "@/state/conversation";
import { ARTIFACT_WRITES, writtenArtifacts } from "@/state/tool-info";
import type { RenderItem } from "@/state/transcript";
import { LoadedResources } from "./loaded-resources";
import { AssistantText, Marker, Thinking, UserMessage } from "./messages";

const failureLabels: Record<RunFailure["reason"], string> = {
  model_error: "The model returned an error",
  no_model: "No model is set",
  turn_limit: "Turn limit reached",
  interrupted: "Interrupted",
  aborted: "Stopped",
  reset: "Conversation reset",
  faulted: "The run failed",
  orphaned: "The run couldn't resume",
  restart_limit: "Restart limit reached",
  nothing_to_answer: "Nothing to answer",
};

/** How far above the view earlier history starts loading, in pixels. */
const EARLIER_MARGIN = 400;

/** Loads earlier history while it scrolls into view, keeping the reader where they were. */
function Earlier(props: { viewport: () => HTMLElement | undefined }) {
  const conversation = useContext(ConversationContext);
  const [failed, setFailed] = createSignal("");
  let sentinel: HTMLDivElement | undefined;
  let loading = false;
  // Near the top, as the observer's margin sees it: one rule for both, or the observer fires and the loop
  // finds nothing to do, and nothing fires again while the sentinel stays inside the margin.
  const inView = () => {
    const root = props.viewport();
    if (!root || !sentinel?.isConnected) return false;
    return (
      sentinel.getBoundingClientRect().bottom >=
      root.getBoundingClientRect().top - EARLIER_MARGIN
    );
  };
  async function load() {
    const root = props.viewport();
    if (loading || !root) return;
    loading = true;
    setFailed("");
    try {
      // Until the history fills the view, or nothing is earlier: then the sentinel is gone.
      while (inView()) {
        const fromEnd = root.scrollHeight - root.scrollTop;
        await conversation.chat.loadEarlier();
        await new Promise(requestAnimationFrame);
        root.scrollTop = root.scrollHeight - fromEnd;
      }
    } catch (reason) {
      setFailed(errorText(reason));
    } finally {
      loading = false;
    }
  }
  onSettled(() => {
    const root = props.viewport();
    if (!sentinel || !root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting) && !failed())
          void load();
      },
      { root, rootMargin: `${EARLIER_MARGIN}px 0px 0px 0px` },
    );
    observer.observe(sentinel);
    // The observer reports crossings only: scrolling within the margin after a load needs its own check.
    const scrolled = () => {
      if (!failed() && inView()) void load();
    };
    root.addEventListener("scroll", scrolled, { passive: true });
    return () => {
      observer.disconnect();
      root.removeEventListener("scroll", scrolled);
    };
  });
  return (
    <div
      ref={(element) => (sentinel = element)}
      class="flex min-h-8 items-center justify-center"
    >
      <Show
        when={failed()}
        fallback={
          <span
            role="status"
            class="flex items-center gap-2 text-xs text-muted-foreground"
          >
            <Spinner />
            Loading earlier messages…
          </span>
        }
      >
        <p
          role="alert"
          class="flex items-center gap-2 text-xs text-muted-foreground"
        >
          Couldn't load earlier messages.
          <Button variant="ghost" size="xs" onClick={() => void load()}>
            Retry
          </Button>
        </p>
      </Show>
    </div>
  );
}

/** A backoff's countdown. `from` is when Durable scheduled it, so a page opened midway shows the time already waited. */
function Retrying(props: { from: number; at: number; error: string }) {
  const [now, setNow] = createSignal(Date.now());
  onSettled(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  });
  const waited = () => {
    const span = props.at - props.from;
    return span > 0 ? Math.min(1, Math.max(0, (now() - props.from) / span)) : 1;
  };
  return (
    <div
      role="status"
      class="flex flex-col gap-1.5 text-xs text-muted-foreground"
    >
      <p>
        Retrying in{" "}
        <span class="font-mono tabular-nums">
          {Math.max(0, Math.ceil((props.at - now()) / 1000))}s
        </span>
        : {props.error}
      </p>
      <div class="h-0.5 w-32 overflow-hidden rounded-full bg-muted">
        <div
          class="h-full origin-left bg-muted-foreground/60 transition-transform duration-250 ease-linear motion-reduce:transition-none"
          style={{ transform: `scaleX(${waited()})` }}
        />
      </div>
    </div>
  );
}

function Row(props: { item: RenderItem }) {
  const conversation = useContext(ConversationContext);
  const state = useContext(AppStateContext);
  const { layout, panel: rightPanel } = state;
  const item = () => props.item;
  const activeCall = () => {
    const aside = state.panel.aside();
    return layout.panelOpen() && aside.kind === "activity"
      ? aside.call
      : undefined;
  };
  return (
    <Switch>
      <Match when={item().kind === "user" && item()} keyed>
        {(user) =>
          user.kind === "user" && (
            <UserMessage
              item={user}
              onEdit={(entry) => void conversation.branchAt(entry)}
            />
          )
        }
      </Match>
      <Match when={item().kind === "text" && item()}>
        {(text) => {
          const value = () => text() as Extract<RenderItem, { kind: "text" }>;
          return (
            <AssistantText
              text={value().text}
              streaming={value().entryId === undefined}
              onBranch={
                value().branchable
                  ? () => void conversation.branchAt(value().entryId ?? 0)
                  : undefined
              }
            />
          );
        }}
      </Match>
      <Match when={item().kind === "thinking" && item()}>
        {(thinking) => {
          const value = () =>
            thinking() as Extract<RenderItem, { kind: "thinking" }>;
          return (
            <Thinking
              text={value().text}
              redacted={value().redacted}
              running={value().running}
              defaultOpen={state.data.settings.values()?.showThinking ?? false}
            />
          );
        }}
      </Match>
      <Match when={item().kind === "tool" && item()}>
        {(tool) => {
          const value = () => tool() as Extract<RenderItem, { kind: "tool" }>;
          const written = createMemo(() => writtenArtifacts(value()));
          // An artifact tool shows the version it wrote; a script shows its line and each version it wrote.
          return (
            <>
              <Show
                when={
                  !ARTIFACT_WRITES.has(value().call.name) || !written().length
                }
              >
                <ToolRow
                  item={value()}
                  selected={activeCall() === value().call.id}
                  onOpen={(call) => rightPanel.show({ kind: "activity", call })}
                />
              </Show>
              <For each={written()} keyed={(a) => `${a.id}:${a.version}`}>
                {(artifact) => <ArtifactCard artifact={artifact()} />}
              </For>
            </>
          );
        }}
      </Match>
      <Match when={item().kind === "marker" && item()}>
        {(marker) => (
          <Marker
            label={(marker() as Extract<RenderItem, { kind: "marker" }>).label}
          />
        )}
      </Match>
      <Match when={item().kind === "error" && item()}>
        {(error) => (
          <p role="status" class="text-sm text-destructive">
            {(error() as Extract<RenderItem, { kind: "error" }>).text}
          </p>
        )}
      </Match>
      <Match when={item().kind === "gap" && item()}>
        {(gap) => (
          <Button
            variant="ghost"
            size="sm"
            class="self-center"
            onClick={() => {
              const value = gap() as Extract<RenderItem, { kind: "gap" }>;
              void conversation.chat.fillGap(value.gap);
            }}
          >
            Load missing messages
          </Button>
        )}
      </Match>
    </Switch>
  );
}

/** The conversation's messages, oldest first: it follows new ones while the reader is at the end. */
export function Transcript() {
  const conversation = useContext(ConversationContext);
  const controller = createScrollAreaController();
  const [viewport, setViewport] = createSignal<HTMLElement>();
  const [atEnd, setAtEnd] = createSignal(true);
  const [visible, setVisible] = createSignal(true);
  onSettled(() => {
    const changed = () => setVisible(document.visibilityState === "visible");
    changed();
    document.addEventListener("visibilitychange", changed);
    return () => document.removeEventListener("visibilitychange", changed);
  });
  createEffect(
    () => ({
      newest: conversation.chat.view()?.newest,
      read: conversation.readThrough(),
      end: atEnd(),
      shown: visible(),
    }),
    ({ newest, read, end, shown }) => {
      if (newest === undefined || !end || !shown) return;
      if (read === undefined || read < newest)
        queueMicrotask(() => void conversation.markRead(newest));
    },
  );
  const [highlight, setHighlight] = createSignal<number | null>(null, {
    ownedWrite: true,
  });
  // A search hit: switch to its branch, load the history around it, then scroll to it. Each step once per hit.
  let switched: object | undefined;
  let loading: object | undefined;
  createEffect(
    () => {
      const hit = conversation.hit.pending();
      return {
        hit: hit && { ...hit.value, key: hit },
        view: conversation.chat.view(),
        items: conversation.items(),
      };
    },
    ({ hit, view, items }) => {
      if (!hit || !view) return;
      if (view.branch !== hit.branch) {
        if (switched === hit.key) return;
        switched = hit.key;
        queueMicrotask(
          () => void conversation.selectBranch(String(hit.branch)),
        );
        return;
      }
      const shown = items.some(
        (item) => "entryId" in item && item.entryId === hit.entry,
      );
      if (!shown) {
        if (loading === hit.key) return;
        loading = hit.key;
        queueMicrotask(() => {
          conversation.chat.loadAround(hit.entry).then(
            () => {
              // Loaded and still not there (a hidden entry): stop looking.
              if (
                !conversation
                  .items()
                  .some(
                    (item) => "entryId" in item && item.entryId === hit.entry,
                  )
              )
                conversation.hit.take();
            },
            () => conversation.hit.take(),
          );
        });
        return;
      }
      const show = () =>
        viewport()
          ?.querySelector(`[data-entry="${hit.entry}"]`)
          ?.scrollIntoView({ block: "center" });
      requestAnimationFrame(() => {
        show();
        // Cards and frames above it size themselves after they mount: show it again once they have.
        setTimeout(show, 300);
        setHighlight(hit.entry);
        conversation.hit.take();
        setTimeout(() => setHighlight(null), 2000);
      });
    },
  );
  const live = () => conversation.chat.view()?.docs["pi.live"];
  const failure = () => live()?.runFailure;
  const retry = () => live()?.generation?.retry;
  const streaming = () => !!live()?.generation?.message;
  const items = createMemo(() =>
    conversation.items().filter((item) => item.kind !== "earlier"),
  );
  const earlier = () =>
    conversation.items().some((item) => item.kind === "earlier");
  return (
    <ScrollArea
      stickToEnd
      controller={controller}
      class="relative flex min-h-0 flex-1 flex-col"
    >
      <ScrollAreaViewport
        ref={(element: HTMLElement) => setViewport(element)}
        role="log"
        aria-label="Conversation"
        onScroll={() => setAtEnd(controller.isAtEnd())}
        class="min-h-0 flex-1 overflow-auto overscroll-contain"
      >
        <ScrollAreaContent class="mx-auto flex w-full max-w-3xl flex-col gap-2 px-4 pt-6 pb-4 md:px-6">
          <Show when={earlier()} fallback={<LoadedResources />}>
            <Earlier viewport={viewport} />
          </Show>
          <For each={items()} keyed={(item) => item.key}>
            {(item) => (
              <div
                data-entry={
                  "entryId" in item()
                    ? (item() as { entryId?: number }).entryId
                    : undefined
                }
                class={[
                  "-mx-2 rounded-2xl px-2 transition-[background-color] duration-150 ease",
                  item().kind === "user" && "mt-4 first:mt-0",
                  highlight() !== null &&
                    "entryId" in item() &&
                    (item() as { entryId?: number }).entryId === highlight() &&
                    "bg-selection",
                ]}
              >
                <Row item={item()} />
              </div>
            )}
          </For>
          <Switch>
            <Match when={retry()}>
              {(value) => (
                <Retrying
                  from={value().from}
                  at={value().at}
                  error={value().error}
                />
              )}
            </Match>
            <Match when={conversation.working() && !streaming()}>
              <p
                role="status"
                class="flex h-7 items-center gap-2 px-2 text-sm text-muted-foreground"
              >
                <Spinner />
                Working…
              </p>
            </Match>
          </Switch>
          <Show when={failure()}>
            {(failed) => (
              <div
                role="alert"
                class="mt-2 flex flex-col gap-2 rounded-3xl bg-removed-muted px-3.5 py-3 text-xs text-foreground"
              >
                <p class="flex items-center gap-2 text-sm font-medium">
                  <TriangleAlert class="text-destructive" />
                  {failed().reason === "turn_limit"
                    ? `Stopped after ${failed().detail ?? "the turn limit"}`
                    : failureLabels[failed().reason]}
                </p>
                <Show
                  when={failed().reason !== "turn_limit" && failed().detail}
                >
                  <p class="text-subtle-foreground">{failed().detail}</p>
                </Show>
                <Show
                  when={
                    failed().reason !== "aborted" &&
                    failed().reason !== "nothing_to_answer"
                  }
                >
                  <Button
                    size="sm"
                    class="self-start"
                    disabled={conversation.running()}
                    onClick={() => void conversation.continueRun()}
                  >
                    Continue
                  </Button>
                </Show>
              </div>
            )}
          </Show>
        </ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar />
      <div class="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
        <ScrollAreaScrollToEnd>
          Jump to latest
          <ArrowDown size={16} strokeWidth={2} absoluteStrokeWidth />
        </ScrollAreaScrollToEnd>
      </div>
    </ScrollArea>
  );
}
