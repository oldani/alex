import {
  ChevronRight,
  GitBranchPlus,
  MessageSquare,
  Pencil,
  ScanSearch,
} from "@lucide/solid";
import { useNavigate } from "@solidjs/router";
import { createSignal, For, Show } from "solid-js";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { IconButton } from "@/components/ui/icon-button";
import type { UserContent } from "@/data/conversation-view";
import { splitComments } from "@/state/comments";
import { splitReport, splitReviewPrompt } from "@/state/review-form";
import { SHOWN_IMAGES } from "@/state/tool-info";
import { textOf, type UserItem } from "@/state/transcript";
import { CopyButton } from "./copy-button";
import { Markdown } from "./markdown";

const actions =
  "flex items-center gap-0.5 opacity-0 transition-opacity duration-150 ease group-hover/message:opacity-100 group-focus-within/message:opacity-100 pointer-coarse:opacity-100";

export function UserMessage(props: {
  item: UserItem;
  onEdit?: (entry: number) => void;
}) {
  const parts = () =>
    typeof props.item.content === "string"
      ? [{ type: "text" as const, text: props.item.content }]
      : props.item.content;
  const allText = () => parts().every((part) => part.type === "text");
  return (
    <div class="group/message flex flex-col items-end gap-1">
      <div class="max-w-4/5 rounded-3xl bg-secondary px-3.5 py-2.5 text-base whitespace-pre-wrap text-secondary-foreground md:text-sm">
        <Show
          when={allText() && folded(textOf(props.item.content))}
          fallback={<Parts parts={parts()} />}
        >
          {(fold) => <Folded fold={fold()} />}
        </Show>
      </div>
      <div class="flex h-6 items-center gap-2">
        <Show when={props.item.outgoing}>
          {(status) => (
            <span role="status" class="text-xs text-muted-foreground">
              {status() === "sending" ? "Sending…" : "Queued"}
            </span>
          )}
        </Show>
        <span class={actions}>
          <CopyButton text={textOf(props.item.content)} label="Copy message" />
          <Show
            when={
              props.item.editable &&
              props.item.entryId !== undefined &&
              props.onEdit
            }
          >
            <IconButton
              label="Edit message"
              size="xs"
              onClick={() => props.onEdit?.(props.item.entryId ?? 0)}
            >
              <Pencil />
            </IconButton>
          </Show>
        </span>
      </div>
    </div>
  );
}

function Parts(props: { parts: Exclude<UserContent, string> }) {
  return (
    <For each={props.parts}>
      {(part) => (
        <Show
          when={part.type === "image" && part}
          fallback={<span>{part.type === "text" ? part.text : ""}</span>}
        >
          {(image) => (
            <Show
              when={SHOWN_IMAGES.has(image().mimeType)}
              fallback={<span>Image preview unavailable</span>}
            >
              <img
                src={`data:${image().mimeType};base64,${image().data}`}
                alt="Attachment"
                loading="lazy"
                class="my-1 max-h-64 max-w-full rounded-2xl object-contain"
              />
            </Show>
          )}
        </Show>
      )}
    </For>
  );
}

type Fold =
  | { kind: "comments"; split: NonNullable<ReturnType<typeof splitComments>> }
  | { kind: "report"; report: NonNullable<ReturnType<typeof splitReport>> }
  | {
      kind: "prompt";
      text: string;
      prompt: NonNullable<ReturnType<typeof splitReviewPrompt>>;
    };

/** A message whose text has a part that folds: a review's report, or a review's first message. */
function folded(text: string): Fold | undefined {
  // An owner's message never holds a report or a review prompt, so comments come first.
  const split = splitComments(text);
  if (split) return { kind: "comments", split };
  const report = splitReport(text);
  if (report) return { kind: "report", report };
  const prompt = splitReviewPrompt(text);
  return prompt ? { kind: "prompt", text, prompt } : undefined;
}

function CommentsCard(props: {
  split: NonNullable<ReturnType<typeof splitComments>>;
}) {
  return (
    <span class="flex flex-col gap-2 whitespace-normal">
      <Show when={props.split.before}>
        <span class="whitespace-pre-wrap">{props.split.before}</span>
      </Show>
      <span class="flex flex-col gap-2 rounded-2xl bg-background px-3 py-2.5">
        <span class="flex items-center gap-1.5 text-xs font-medium text-subtle-foreground">
          <MessageSquare />
          Comments · {props.split.comments.length}
        </span>
        <ol class="flex flex-col gap-3">
          <For each={props.split.comments}>
            {(comment) => (
              <li class="flex min-w-0 flex-col gap-1">
                <span class="text-xs">
                  <span class="font-mono">{comment.location}</span>{" "}
                  <span class="text-muted-foreground">({comment.place})</span>
                </span>
                <pre class="max-h-40 overflow-auto rounded-xl bg-code p-2 font-mono text-xs text-subtle-foreground">
                  {comment.quote}
                </pre>
                <Show when={comment.note}>
                  <span class="text-sm whitespace-pre-wrap">
                    {comment.note}
                  </span>
                </Show>
              </li>
            )}
          </For>
        </ol>
      </span>
    </span>
  );
}

function Folded(props: { fold: Fold }) {
  const navigate = useNavigate();
  return (
    <Show
      when={props.fold.kind === "comments" && props.fold.split}
      fallback={<FoldedReview fold={props.fold} navigate={navigate} />}
    >
      {(split) => <CommentsCard split={split()} />}
    </Show>
  );
}

function FoldedReview(props: {
  fold: Fold;
  navigate: ReturnType<typeof useNavigate>;
}) {
  const navigate = (path: string) => props.navigate(path);
  return (
    <Show
      when={props.fold.kind === "report" && props.fold.report}
      fallback={
        <Show when={props.fold.kind === "prompt" && props.fold}>
          {(fold) => (
            <span class="flex flex-col gap-2">
              <span>{fold().prompt.heading}</span>
              <Show when={fold().prompt.instructions}>
                <span>{fold().prompt.instructions}</span>
              </Show>
              <Collapsible>
                <CollapsibleTrigger class="group flex h-7 cursor-default items-center gap-1 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30">
                  <ChevronRight
                    size={12}
                    class="transition-[rotate] duration-200 ease-out group-data-open:rotate-90"
                  />
                  Show prompt
                </CollapsibleTrigger>
                <CollapsiblePanel>
                  <span class="block text-xs text-muted-foreground">
                    {fold().text}
                  </span>
                </CollapsiblePanel>
              </Collapsible>
            </span>
          )}
        </Show>
      }
    >
      {(report) => (
        <span class="flex flex-col gap-2 whitespace-normal">
          <Show when={report().before}>
            <span class="whitespace-pre-wrap">{report().before}</span>
          </Show>
          <span class="flex flex-col gap-2 rounded-2xl bg-background px-3 py-2.5">
            <span class="flex items-center gap-1.5 text-xs font-medium text-subtle-foreground">
              <ScanSearch />
              Review report
            </span>
            <Markdown text={report().report} class="text-sm" />
            <a
              href={`/c/${report().conversation}`}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey) return;
                event.preventDefault();
                navigate(`/c/${report().conversation}`);
              }}
              class="self-start text-xs text-link underline decoration-link/40 underline-offset-2 hover:decoration-current"
            >
              Open the review
            </a>
          </span>
          <Show when={report().after}>
            <span class="text-xs whitespace-pre-wrap text-muted-foreground">
              {report().after}
            </span>
          </Show>
        </span>
      )}
    </Show>
  );
}

export function AssistantText(props: {
  text: string;
  /** Branch from here: continues after this answer. */
  onBranch?: (() => void) | undefined;
  streaming?: boolean;
}) {
  return (
    <div class="group/message flex flex-col gap-1">
      <Markdown
        text={props.text}
        class="text-base leading-7 md:text-sm md:leading-6"
      />
      <Show when={!props.streaming}>
        <span class={actions}>
          <CopyButton text={props.text} label="Copy message" />
          <Show when={props.onBranch}>
            {(branch) => (
              <IconButton
                label="Branch from here"
                size="xs"
                onClick={() => branch()()}
              >
                <GitBranchPlus />
              </IconButton>
            )}
          </Show>
        </span>
      </Show>
    </div>
  );
}

export function Thinking(props: {
  text: string;
  redacted: boolean;
  running: boolean;
  defaultOpen: boolean;
}) {
  const [open, setOpen] = createSignal(() => props.defaultOpen);
  return (
    <Collapsible open={open()} onOpenChange={setOpen}>
      <CollapsibleTrigger class="group flex h-7 cursor-default items-center gap-1.5 rounded-xl px-2 text-sm text-muted-foreground outline-none transition-hover hover:bg-accent hover:text-accent-foreground focus-visible:ring-3 focus-visible:ring-ring/30">
        <ChevronRight
          size={12}
          aria-hidden="true"
          class="transition-[rotate] duration-200 ease-out group-data-open:rotate-90"
        />
        <span class={props.running ? "motion-safe:trace-shimmer" : undefined}>
          Thinking
        </span>
        <Show when={props.running}>
          <span class="sr-only"> in progress</span>
        </Show>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <p class="border-s border-border ms-3.5 ps-3 py-1 text-sm whitespace-pre-wrap text-muted-foreground">
          {props.redacted ? "The provider hid this thinking." : props.text}
        </p>
      </CollapsiblePanel>
    </Collapsible>
  );
}

export function Marker(props: { label: string }) {
  return (
    <div class="flex items-center gap-3 py-1 text-xs text-muted-foreground">
      <span class="h-px flex-1 bg-border" />
      {props.label}
      <span class="h-px flex-1 bg-border" />
    </div>
  );
}
