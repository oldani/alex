import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { ActiveConversation } from "@/features/conversations/use-active-conversation";
import { useReplicaState } from "@/features/conversations/use-conversation";
import { useMarkRead } from "@/features/conversations/use-mark-read";
import { useScrollAnchor } from "@/features/conversations/use-scroll-anchor";
import { useScrollToHit } from "@/features/conversations/use-scroll-to-hit";
import { useSearchTarget } from "@/features/search/use-search-target";
import {
  failure,
  retry,
  streaming,
  toItems,
  withOutgoing,
  type RenderItem,
} from "@/features/conversations/selectors";
import {
  MessageScrollerProvider,
  MessageScroller,
  MessageScrollerViewport,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerButton,
} from "@/components/ui/message-scroller";
import {
  Message,
  MessageContent,
  MessageHeader,
} from "@/components/ui/message";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import { Marker, MarkerContent } from "@/components/ui/marker";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Markdown } from "@/components/markdown";
import { ResourcesPanel } from "@/components/resources-panel";
import type { ResourcesState } from "@/features/composer/use-resources";
import {
  ConversationTool,
  ImageThumbnail,
} from "@/components/conversation-tool";

import type { ConversationFilesState } from "@/features/files/use-conversation-files";
import { changesAfter } from "@/features/files/turns";
import { StepChanges, TurnChanges } from "@/features/files/changes";

function Thinking({
  item,
  expanded,
}: {
  item: Extract<RenderItem, { kind: "thinking" }>;
  expanded: boolean;
}) {
  return (
    <Trace>
      {/* Re-keyed so toggling "show thinking" resets every block's local choice. */}
      <TraceCollapsible key={String(expanded)} defaultOpen={expanded}>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceTitle>Thinking</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent className="whitespace-pre-wrap">
          {item.redacted ? "Thinking hidden by the provider" : item.text}
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}
function Earlier({
  load,
  oldest,
}: {
  load: () => Promise<void>;
  oldest?: number | undefined;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [loading, setLoading] = useState(false);
  async function fetchEarlier() {
    setLoading(true);
    try {
      await load();
    } finally {
      setLoading(false);
    }
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: only new earliest entries rearm auto-loading, never a failed fetch.
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          void fetchEarlier();
        }
      },
      { root: element.closest('[data-slot="message-scroller-viewport"]') },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [oldest, load]);
  return (
    <Button
      ref={ref}
      variant="ghost"
      size="sm"
      disabled={loading}
      onClick={() => {
        void fetchEarlier();
      }}
    >
      {loading && <Spinner />}Load earlier
    </Button>
  );
}
function Retry({ at, error }: { at: number; error: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  return (
    <p role="status" className="text-sm text-muted-foreground">
      Retrying in {Math.max(0, Math.ceil((at - now) / 1000))}s: {error}
    </p>
  );
}
function Row({
  item,
  expandedTools,
  showThinking,
}: {
  item: RenderItem;
  expandedTools: boolean;
  showThinking: boolean;
}): ReactNode {
  switch (item.kind) {
    case "user": {
      const parts =
        typeof item.content === "string"
          ? [{ type: "text" as const, text: item.content }]
          : item.content;
      return (
        <Message align="end">
          <MessageContent>
            <MessageHeader>
              You
              {item.outgoing && (
                <span role="status" className="text-muted-foreground">
                  {" · "}
                  {item.outgoing === "sending" ? "Sending…" : "Queued"}
                </span>
              )}
            </MessageHeader>
            <Bubble variant="secondary" align="end">
              <BubbleContent className="whitespace-pre-wrap">
                {parts.map((part, position) =>
                  part.type === "text" ? (
                    // biome-ignore lint/suspicious/noArrayIndexKey: immutable user content parts retain their positions.
                    <span key={position}>{part.text}</span>
                  ) : (
                    <ImageThumbnail
                      key={part.data}
                      data={part.data}
                      mimeType={part.mimeType}
                    />
                  ),
                )}
              </BubbleContent>
            </Bubble>
          </MessageContent>
        </Message>
      );
    }
    case "assistantText":
      return (
        <Message>
          <MessageContent>
            <Markdown text={item.text} />
          </MessageContent>
        </Message>
      );
    case "thinking":
      return <Thinking item={item} expanded={showThinking} />;
    case "toolCall":
      return <ConversationTool item={item} expanded={expandedTools} />;
    case "system":
      return null;
    case "reset":
    case "compaction":
      return (
        <Marker>
          <MarkerContent>
            {item.kind === "reset" ? "Conversation reset" : "Context compacted"}
          </MarkerContent>
        </Marker>
      );
    case "error":
      return (
        <p role="status" className="text-sm text-destructive">
          {item.text}
        </p>
      );
    case "gap":
    case "loadEarlier":
      return null;
    default: {
      const exhaustive: never = item;
      return exhaustive;
    }
  }
}
/**
 * Marks the conversation read while its newest entry is in view, keeps its scroll anchor, and shows a search hit.
 * Reports the highlighted entry (a search hit just shown).
 */
function TranscriptEffects(props: {
  id: string | undefined;
  newest: number | undefined;
  readThrough: number | undefined;
  items: readonly RenderItem[];
  oldest: number | undefined;
  loadEarlier: (() => Promise<void>) | undefined;
  loadAround: ((entryId: number) => Promise<void>) | undefined;
  onHighlight: (entryId: number | undefined) => void;
}) {
  useMarkRead(props.id, props.newest, props.readThrough);
  const [target] = useSearchTarget();
  // Decided once, at mount: a page opened for a search hit doesn't restore its old anchor.
  const [forHit] = useState(() => target?.conversation === props.id);
  const { highlight } = useScrollToHit({
    id: props.id,
    items: props.items,
    ready: props.newest !== undefined || props.items.length > 0,
    loadAround: props.loadAround,
  });
  const { onHighlight } = props;
  useEffect(() => onHighlight(highlight), [highlight, onHighlight]);
  const keys = useMemo(
    () => props.items.map((item) => item.key),
    [props.items],
  );
  useScrollAnchor({
    id: props.id,
    keys,
    oldest: props.oldest,
    hasEarlier: props.items.some((item) => item.kind === "loadEarlier"),
    loadEarlier: props.loadEarlier,
    skipRestore: forHit,
  });
  return null;
}
const failureLabels = {
  model_error: "The model returned an error",
  no_model: "No model is set",
  turn_limit: "Turn limit reached",
  interrupted: "Interrupted",
  aborted: "Stopped",
  reset: "Conversation reset",
  faulted: "The run failed",
  orphaned: "The run could not resume",
  restart_limit: "Restart limit reached",
  nothing_to_answer: "Nothing to answer",
};
export function ConversationView({
  active,
  expandedTools,
  showThinking,
  resources,
  files,
}: {
  files: ConversationFilesState;
  active: ActiveConversation;
  resources: ResourcesState;
  expandedTools: boolean;
  showThinking: boolean;
}) {
  const { replica, running } = active;
  const transcript = useReplicaState(replica, (s) => s.transcript);
  const live = useReplicaState(replica, (s) => s.view?.docs["pi.live"]);
  // Re-renders that don't change the transcript (toggles) keep its items.
  const items = useMemo(
    () => withOutgoing(toItems(transcript), active.pending),
    [transcript, active.pending],
  );
  const { stepRows, turnRows } = useMemo(
    () => changesAfter(items, files.steps, running),
    [items, files.steps, running],
  );
  const failed = failure(live);
  const backoff = retry(live);
  const partial = streaming(live);
  const newest = useReplicaState(replica, (s) => s.view?.entries.at(-1)?.id);
  const oldest = transcript?.items.find((item) => item.kind === "entry")?.entry
    .id;
  const [highlight, setHighlight] = useState<number>();
  return (
    <MessageScrollerProvider autoScroll>
      <TranscriptEffects
        id={active.id}
        newest={newest}
        readThrough={active.readThrough}
        items={items}
        oldest={oldest}
        loadEarlier={replica?.loadEarlier}
        loadAround={replica?.loadAround}
        onHighlight={setHighlight}
      />
      <MessageScroller>
        <MessageScrollerViewport>
          <MessageScrollerContent className="mx-auto max-w-3xl p-4 md:p-8">
            {/* Like pi's startup header: what this conversation loads, above its history. */}
            {!items.some((item) => item.kind === "loadEarlier") && (
              <ResourcesPanel state={resources} />
            )}
            {items.map((item) => {
              const step = stepRows.get(item.key),
                turn = turnRows.get(item.key);
              return (
                <MessageScrollerItem
                  key={item.key}
                  messageId={item.key}
                  scrollAnchor={item.kind === "user"}
                  className={cn(
                    "-mx-2 rounded-lg px-2 transition-colors duration-700",
                    highlight !== undefined &&
                      item.entryId === highlight &&
                      "bg-accent",
                  )}
                >
                  {item.kind === "loadEarlier" && replica ? (
                    <Earlier load={replica.loadEarlier} oldest={oldest} />
                  ) : item.kind === "gap" ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        void replica?.fillGap(item.gap);
                      }}
                    >
                      Load missing messages
                    </Button>
                  ) : (
                    <Row
                      item={item}
                      expandedTools={expandedTools}
                      showThinking={showThinking}
                    />
                  )}
                  {step && (
                    <StepChanges
                      step={step}
                      data={files}
                      id={active.id ?? ""}
                    />
                  )}
                  {turn && (
                    <TurnChanges
                      turn={turn}
                      data={files}
                      id={active.id ?? ""}
                    />
                  )}
                </MessageScrollerItem>
              );
            })}
            {backoff ? (
              <Retry {...backoff} />
            ) : (
              running &&
              !partial && (
                <div
                  role="status"
                  className="flex items-center gap-2 text-sm text-muted-foreground"
                >
                  <Spinner />
                  Working…
                </div>
              )
            )}
            {failed && (
              <Alert>
                <AlertTitle>
                  {failed.reason === "turn_limit"
                    ? `Stopped after ${failed.detail ?? "the turn limit"}`
                    : failureLabels[failed.reason]}
                </AlertTitle>
                <AlertDescription>
                  {failed.reason !== "turn_limit" && failed.detail}
                  <div>
                    {failed.reason !== "aborted" &&
                      failed.reason !== "nothing_to_answer" && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!!running}
                          onClick={() => void active.continueRun()}
                        >
                          Continue
                        </Button>
                      )}
                  </div>
                </AlertDescription>
              </Alert>
            )}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton size="sm">Jump to latest</MessageScrollerButton>
      </MessageScroller>
    </MessageScrollerProvider>
  );
}
