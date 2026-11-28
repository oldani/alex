import { MessageSquare, X } from "@lucide/solid";
import type { ReviewComment } from "@plugins/chat/contract";
import { For, Show } from "solid-js";
import { UnstyledButton } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { commentLocation } from "@/state/comments";

const preview = (text: string) =>
  text.length > 60 ? `${text.slice(0, 59)}…` : text;

/** The comments the next message carries; pressing one opens it where it was made. */
export function CommentTray(props: {
  comments: readonly ReviewComment[];
  onOpen: (comment: ReviewComment) => void;
  onRemove: (id: string) => void;
  /** Said under the comments, such as what a new worktree won't have. */
  note?: string | undefined;
}) {
  return (
    <Show when={props.comments.length}>
      <div class="mb-2 flex flex-col gap-1.5">
        <ul aria-label="Review comments" class="flex flex-wrap gap-1.5">
          <For each={props.comments} keyed={(comment) => comment.id}>
            {(comment) => (
              <li class="flex max-w-64 min-w-0 items-center rounded-2xl border border-border bg-card ps-1">
                <UnstyledButton
                  aria-label={`Open comment on ${commentLocation(comment())}`}
                  onClick={() => props.onOpen(comment())}
                  class="flex min-w-0 flex-1 cursor-default items-center gap-1.5 rounded-xl px-1.5 py-1 text-start outline-none transition-hover hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/30"
                >
                  <MessageSquare class="shrink-0 text-muted-foreground" />
                  <span class="flex min-w-0 flex-col">
                    <span class="truncate-start font-mono text-xs text-foreground">
                      <bdi>{commentLocation(comment())}</bdi>
                    </span>
                    <span class="truncate text-xs text-muted-foreground">
                      {comment().text ? preview(comment().text) : "Cited"}
                    </span>
                  </span>
                </UnstyledButton>
                <IconButton
                  label={`Remove comment on ${commentLocation(comment())}`}
                  size="xs"
                  onClick={() => props.onRemove(comment().id)}
                >
                  <X />
                </IconButton>
              </li>
            )}
          </For>
        </ul>
        <Show when={props.note}>
          <p class="px-1 text-xs text-muted-foreground">{props.note}</p>
        </Show>
      </div>
    </Show>
  );
}
