import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CheckIcon, CopyIcon, GitBranchPlus, Pencil } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ActiveConversation } from "@/features/conversations/use-active-conversation";
import { useReplicaState } from "@/features/conversations/use-conversation";
import { useMarkRead } from "@/features/conversations/use-mark-read";
import { useScrollAnchor } from "@/features/conversations/use-scroll-anchor";
import { useScrollToHit } from "@/features/conversations/use-scroll-to-hit";
import {
  useSearchTarget,
  type SearchTarget,
} from "@/features/search/use-search-target";
import {
  failure,
  retry,
  streaming,
  toItems,
  withBranchPoints,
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
  MessageFooter,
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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Markdown } from "@/components/markdown";
import { isReviewText, ReviewText } from "@/features/reviews/review-messages";
import { splitComments } from "@/features/files/comments";
import { CommentsCard } from "@/features/files/comments-card";
import { ResourcesPanel } from "@/components/resources-panel";
import type { ResourcesState } from "@/features/composer/use-resources";
import {
  ConversationTool,
  ImageThumbnail,
} from "@/components/conversation-tool";

/** An icon-only message action with its tooltip. */
function MessageAction({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-xs"
            variant="ghost"
            className="pointer-coarse:size-9"
            disabled={disabled}
            aria-label={label}
            onClick={onClick}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function CopyMessageAction({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <MessageAction
      disabled={!text}
      label={copied ? "Copied message" : "Copy message"}
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(
          () => setCopied(true),
          () => setCopied(false),
        );
      }}
    >
      {copied ? (
        <CheckIcon className="size-3" />
      ) : (
        <CopyIcon className="size-3" />
      )}
    </MessageAction>
  );
}

function AssistantMessage({
  text,
  onBranch,
}: {
  text: string;
  /** Branch from here: continues after this answer. */
  onBranch: (() => void) | undefined;
}) {
  return (
    <Message>
      <MessageContent className="gap-1 text-lg">
        <Markdown text={text} />
        <MessageFooter>
          <CopyMessageAction text={text} />
          {onBranch && (
            <MessageAction label="Branch from here" onClick={onBranch}>
              <GitBranchPlus className="size-3" />
            </MessageAction>
          )}
        </MessageFooter>
      </MessageContent>
    </Message>
  );
}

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
  onBranch,
}: {
  item: RenderItem;
  expandedTools: boolean;
  showThinking: boolean;
  /** Continues at a committed message (Edit, Branch from here); the server refuses while a run goes on. */
  onBranch: (entryId: number) => void;
}): ReactNode {
  const entryId = item.entryId;
  switch (item.kind) {
    case "user": {
      const parts =
        typeof item.content === "string"
          ? [{ type: "text" as const, text: item.content }]
          : item.content;
      const joined = parts
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join("");
      const allText = parts.every((part) => part.type === "text");
      // Owner messages never hold a report or a review prompt, so comments come first.
      const sentComments = allText ? splitComments(joined) : null;
      return (
        <Message align="end">
          <MessageContent className="gap-1">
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
              <BubbleContent className="text-lg whitespace-pre-wrap">
                {allText && sentComments ? (
                  <CommentsCard split={sentComments} />
                ) : allText && isReviewText(joined) ? (
                  <ReviewText text={joined} />
                ) : (
                  parts.map((part, position) =>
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
                  )
                )}
              </BubbleContent>
            </Bubble>
            {/* On hover and keyboard focus; always on touch screens, which have no hover. */}
            <MessageFooter className="opacity-0 transition-opacity duration-150 ease-out group-focus-within/row:opacity-100 group-hover/row:opacity-100 pointer-coarse:opacity-100 [@media(hover:none)]:opacity-100">
              <CopyMessageAction text={joined} />
              {item.editable && entryId !== undefined && (
                <MessageAction
                  label="Edit message"
                  onClick={() => onBranch(entryId)}
                >
                  <Pencil className="size-3" />
                </MessageAction>
              )}
            </MessageFooter>
          </MessageContent>
        </Message>
      );
    }
    case "assistantText":
      return (
        <AssistantMessage
          text={item.text}
          onBranch={
            item.branchable && entryId !== undefined
              ? () => onBranch(entryId)
              : undefined
          }
        />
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
  /** The branch the transcript shows: a hit in another branch waits for the switch to it. */
  branch: number | undefined;
  selectBranch: (branch: string) => Promise<boolean>;
}) {
  useMarkRead(props.id, props.newest, props.readThrough);
  const [target, setTarget] = useSearchTarget();
  // Decided once, at mount: a page opened for a search hit doesn't restore its old anchor.
  const [forHit] = useState(() => target?.conversation === props.id);
  // A hit in another branch switches to it once (refused while a run goes on: the error shows, the hit is dropped).
  const hit =
    target?.conversation === props.id && props.branch !== undefined
      ? target
      : undefined;
  const elsewhere = !!hit && hit.branch !== props.branch;
  const switched = useRef<SearchTarget>(undefined);
  const { selectBranch } = props;
  useEffect(() => {
    if (!hit || !elsewhere || switched.current === hit) return;
    switched.current = hit;
    void selectBranch(String(hit.branch)).then((ok) => {
      if (!ok) setTarget(null);
    });
  }, [hit, elsewhere, selectBranch, setTarget]);
  const { highlight } = useScrollToHit({
    id: props.id,
    items: props.items,
    ready: !elsewhere && (props.newest !== undefined || props.items.length > 0),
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
}: {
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
    () => withBranchPoints(withOutgoing(toItems(transcript), active.pending)),
    [transcript, active.pending],
  );
  const failed = failure(live);
  const backoff = retry(live);
  const partial = streaming(live);
  const newest = useReplicaState(replica, (s) => s.view?.entries.at(-1)?.id);
  const branch = useReplicaState(replica, (s) => s.view?.conversation.id);
  const oldest = transcript?.items.find((item) => item.kind === "entry")?.entry
    .id;
  const [highlight, setHighlight] = useState<number>();
  const { branchAt } = active;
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
        branch={branch}
        selectBranch={active.selectBranch}
      />
      <MessageScroller>
        <MessageScrollerViewport>
          <MessageScrollerContent className="mx-auto max-w-3xl gap-3 p-4 md:p-8">
            {/* Like pi's startup header: what this conversation loads, above its history. */}
            {!items.some((item) => item.kind === "loadEarlier") && (
              <ResourcesPanel state={resources} />
            )}
            {items.map((item) => (
              <MessageScrollerItem
                key={item.key}
                messageId={item.key}
                scrollAnchor={item.kind === "user"}
                className={cn(
                  "group/row -mx-2 rounded-lg px-2 transition-colors duration-700",
                  item.kind === "user" && "mt-3",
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
                    onBranch={branchAt}
                  />
                )}
              </MessageScrollerItem>
            ))}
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
