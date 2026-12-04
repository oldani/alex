import { LucideProvider } from "@lucide/solid";
import type { DiffLineAnnotation, SelectedLineRange } from "@pierre/diffs";
import type { ReviewComment } from "@plugins/chat/contract";
import type { Stage } from "@plugins/files/contract";
import { render, type JSX } from "@solidjs/web";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onSettled,
  Show,
} from "solid-js";
import type { LineInteraction } from "@/components/pierre/lines";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { uuidv7 } from "@/lib/ids";
import { age } from "@/lib/time";
import type { CommentStore } from "@/state/comment-store";
import {
  anchor,
  commentLocation,
  MAX_QUOTE,
  quoteLines,
} from "@/state/comments";

/** Where the shown lines come from; comments made here keep it. */
export type CommentPlace = {
  path: string;
  view: ReviewComment["view"];
  stage: Stage | null;
  commit: string | null;
};
export type CommentMark = { kind: "draft" } | { kind: "comment"; id: string };
type Draft = Pick<ReviewComment, "side" | "start" | "end" | "quote">;

function Thread(props: { children: JSX.Element }) {
  return (
    <div class="flex flex-col gap-2 border-y border-border bg-sidebar px-3 py-2.5 font-sans text-sm text-foreground">
      {props.children}
    </div>
  );
}

/** A comment's text box: Comment (or Save), Cite for a new one, and Cancel. Esc cancels; ⌘↵ saves. */
function Editor(props: {
  label: string;
  initial: string;
  editing: boolean;
  tooLong: boolean;
  onSave: (text: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = createSignal(() => props.initial);
  const ready = () => !props.tooLong && text().trim() !== "";
  return (
    <Thread>
      <Textarea
        aria-label={props.label}
        placeholder={props.editing ? "Edit comment" : "Add a comment"}
        maxlength={4000}
        rows={2}
        autoResize
        value={text()}
        onValueChange={(value) => setText(value)}
        ref={(element: HTMLTextAreaElement) =>
          queueMicrotask(() => element.focus())
        }
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            props.onCancel();
          } else if (
            event.key === "Enter" &&
            (event.metaKey || event.ctrlKey)
          ) {
            event.preventDefault();
            if (ready()) props.onSave(text());
          }
        }}
        class="max-h-40 min-h-14"
      />
      <Show when={props.tooLong}>
        <p class="text-xs text-destructive">
          Select fewer lines: a comment quotes at most 8,000 characters.
        </p>
      </Show>
      <div class="flex items-center gap-1">
        <Button
          variant="primary"
          size="sm"
          disabled={!ready()}
          onClick={() => props.onSave(text())}
        >
          {props.editing ? "Save" : "Comment"}
        </Button>
        <Show when={!props.editing}>
          <Button
            variant="ghost"
            size="sm"
            disabled={props.tooLong}
            onClick={() => props.onSave("")}
          >
            Cite
          </Button>
        </Show>
        <Button variant="ghost" size="sm" onClick={() => props.onCancel()}>
          Cancel
        </Button>
      </div>
    </Thread>
  );
}

function Saved(props: {
  comment: ReviewComment;
  outdated: boolean;
  now: number;
  onEdit: () => void;
  onRemove: () => void;
}) {
  return (
    <Thread>
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span class="font-medium">You</span>
        <span class="font-mono text-xs text-muted-foreground tabular-nums">
          {age(props.comment.createdAt, props.now)}
        </span>
        <Show when={props.outdated}>
          <span class="font-mono text-xs text-muted-foreground">
            {commentLocation(props.comment)}
          </span>
          <Badge>Outdated</Badge>
        </Show>
      </div>
      <Show when={props.outdated}>
        <pre class="max-h-32 overflow-auto rounded-xl bg-code p-2 font-mono text-xs text-subtle-foreground">
          {props.comment.quote}
        </pre>
      </Show>
      <p class="break-words whitespace-pre-wrap">
        <Show
          when={props.comment.text}
          fallback={<span class="text-muted-foreground">Cited</span>}
        >
          {props.comment.text}
        </Show>
      </p>
      <div class="flex gap-1">
        <Button variant="ghost" size="xs" onClick={() => props.onEdit()}>
          Edit
        </Button>
        <Button variant="ghost" size="xs" onClick={() => props.onRemove()}>
          Delete
        </Button>
      </div>
    </Thread>
  );
}

/**
 * Comments on the lines of one file or diff: a gutter press or a finished selection opens a draft under the range's
 * last line, saved comments show where their lines are now, and those whose lines are gone list above the code.
 * `texts` are the shown sides' text (a file has only `new`).
 */
export function createCommentSurface(options: {
  store: () => CommentStore | undefined;
  place: () => CommentPlace;
  texts: () => { old?: string | undefined; new?: string | undefined };
  now: () => number;
}) {
  const [draft, setDraft] = createSignal<Draft | null>(null);
  const [editing, setEditing] = createSignal<string | null>(null);
  const textOf = (side: ReviewComment["side"]) =>
    side === "deletions" ? options.texts().old : options.texts().new;
  const mine = createMemo(() => {
    const place = options.place();
    return (options.store()?.comments() ?? []).filter(
      (c) =>
        c.path === place.path &&
        c.view === place.view &&
        c.stage === place.stage &&
        c.commit === place.commit,
    );
  });
  const placed = createMemo(() =>
    mine().map((comment) => {
      const text = textOf(comment.side);
      return { comment, at: text === undefined ? null : anchor(comment, text) };
    }),
  );
  const open = (range: SelectedLineRange | null) => {
    if (!range || (range.endSide && range.side && range.endSide !== range.side))
      return;
    const side =
      options.place().view === "file"
        ? "additions"
        : (range.side ?? "additions");
    const text = textOf(side);
    if (text === undefined) return;
    const start = Math.min(range.start, range.end);
    const end = Math.max(range.start, range.end);
    setEditing(null);
    setDraft({ side, start, end, quote: quoteLines(text, start, end) });
  };
  const thread = (id: string, outdated: boolean) => () => {
    const comment = () => mine().find((c) => c.id === id);
    return (
      <Show when={comment()}>
        {(value) => (
          <Show
            when={editing() === id}
            fallback={
              <Saved
                comment={value()}
                outdated={outdated}
                now={options.now()}
                onEdit={() => {
                  setDraft(null);
                  setEditing(id);
                }}
                onRemove={() => options.store()?.remove(id)}
              />
            }
          >
            <Editor
              label={`Edit comment on ${commentLocation(value())}`}
              initial={value().text}
              editing
              tooLong={false}
              onCancel={() => setEditing(null)}
              onSave={(text) => {
                options.store()?.update(id, text);
                setEditing(null);
              }}
            />
          </Show>
        )}
      </Show>
    );
  };
  const draftThread = () => (
    <Show when={draft()}>
      {(value) => (
        <Editor
          label={`Comment on ${commentLocation({ path: options.place().path, ...value() })}`}
          initial=""
          editing={false}
          tooLong={value().quote.length > MAX_QUOTE}
          onCancel={() => setDraft(null)}
          onSave={(text) => {
            options.store()?.add({
              id: uuidv7(),
              ...options.place(),
              ...value(),
              text,
              createdAt: Date.now(),
            });
            setDraft(null);
          }}
        />
      )}
    </Show>
  );

  // Pierre places each annotation's element under its line; each is its own Solid root, kept by key.
  const hosts = new Map<
    string,
    { element: HTMLElement; dispose: () => void }
  >();
  const host = (key: string, view: () => JSX.Element) => {
    let entry = hosts.get(key);
    if (!entry) {
      const element = document.createElement("div");
      const made = { element, dispose: () => {}, gone: false };
      // Pierre asks while it renders, which may be inside an effect: the root starts right after.
      queueMicrotask(() => {
        if (made.gone) return;
        made.dispose = render(
          () => (
            <LucideProvider size={16} strokeWidth={1.5} absoluteStrokeWidth>
              {view()}
            </LucideProvider>
          ),
          element,
        );
      });
      hosts.set(
        key,
        (entry = {
          element,
          dispose: () => {
            made.gone = true;
            made.dispose();
          },
        }),
      );
    }
    return entry.element;
  };
  const annotations = createMemo(() => {
    const marks: DiffLineAnnotation<CommentMark>[] = [];
    for (const { comment, at } of placed())
      if (at)
        marks.push({
          side: comment.side,
          lineNumber: at.end,
          metadata: { kind: "comment", id: comment.id },
        });
    const value = draft();
    if (value)
      marks.push({
        side: value.side,
        lineNumber: value.end,
        metadata: { kind: "draft" },
      });
    return marks;
  });
  createEffect(annotations, (marks) => {
    const keep = new Set(
      marks.map((m) => (m.metadata.kind === "draft" ? "draft" : m.metadata.id)),
    );
    for (const [key, entry] of hosts)
      if (!keep.has(key)) {
        entry.dispose();
        hosts.delete(key);
      }
  });
  onSettled(() => () => {
    for (const entry of hosts.values()) entry.dispose();
    hosts.clear();
  });

  const lines = createMemo((): LineInteraction<CommentMark> | undefined =>
    options.store()
      ? {
          annotations: annotations(),
          render: (annotation) => {
            const mark = annotation.metadata;
            return mark.kind === "draft"
              ? host("draft", draftThread)
              : host(mark.id, thread(mark.id, false));
          },
          selected: draft()
            ? {
                start: draft()?.start ?? 0,
                end: draft()?.end ?? 0,
                side: draft()?.side ?? "additions",
              }
            : null,
          onSelect: open,
        }
      : undefined,
  );
  const outdated = () =>
    placed()
      .filter((p) => !p.at)
      .map((p) => p.comment);
  const Above = () => (
    <Show when={outdated().length || options.store()?.error()}>
      <div class="flex flex-col">
        <Show when={options.store()?.error()}>
          {(error) => (
            <p role="alert" class="px-3 py-2 text-xs text-destructive">
              {error()}
            </p>
          )}
        </Show>
        <For each={outdated()} keyed={(c) => c.id}>
          {(comment) => <>{thread(comment().id, true)()}</>}
        </For>
      </div>
    </Show>
  );
  return { lines, Above };
}
