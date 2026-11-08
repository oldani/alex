import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ConversationWorkspace } from "@/features/conversations/use-conversation-workspace";
import {
  failure,
  retry,
  streaming,
  toItems,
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
import {
  ConversationTool,
  ImageThumbnail,
} from "@/components/conversation-tool";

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
            <MessageHeader>You</MessageHeader>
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
  ws,
  expandedTools,
  showThinking,
}: {
  ws: ConversationWorkspace;
  expandedTools: boolean;
  showThinking: boolean;
}) {
  const { transcript } = ws.current;
  // Unrelated workspace renders (sidebar, settings) keep the same transcript object.
  const items = useMemo(() => toItems(transcript), [transcript]);
  const failed = failure(ws.current.view);
  const backoff = retry(ws.current.view);
  const partial = streaming(ws.current.view);
  const oldest = transcript?.items.find((item) => item.kind === "entry")?.entry
    .id;
  return (
    <MessageScrollerProvider autoScroll>
      <MessageScroller>
        <MessageScrollerViewport>
          <MessageScrollerContent className="mx-auto max-w-3xl p-4 md:p-8">
            {items.map((item) => (
              <MessageScrollerItem
                key={item.key}
                messageId={item.key}
                scrollAnchor={item.kind === "user"}
              >
                {item.kind === "loadEarlier" && ws.current.loadEarlier ? (
                  <Earlier load={ws.current.loadEarlier} oldest={oldest} />
                ) : item.kind === "gap" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void ws.current.fillGap?.(item.gap);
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
              </MessageScrollerItem>
            ))}
            {backoff ? (
              <Retry {...backoff} />
            ) : (
              ws.running &&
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
                          disabled={!!ws.running}
                          onClick={ws.continueRun}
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
