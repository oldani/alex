import { Plus, ScanSearch, X } from "@lucide/solid";
import { useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import type { Review } from "@plugins/reviews/contract";
import { targetHint } from "@plugins/reviews/prompt";
import { createEffect, createSignal, For, Show, useContext } from "solid-js";
import { Badge } from "@/components/ui/badge";
import { Button, UnstyledButton } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Spinner } from "@/components/ui/spinner";
import { createViewStack, ViewStack } from "@/components/ui/view-stack";
import { age } from "@/lib/time";
import { AppStateContext } from "@/state/app-state";
import { ConversationContext } from "@/state/conversation";
import type { ReviewRequest } from "@/state/review-form";
import {
  createReviewForm,
  ReviewFormPage,
  TargetPicker,
  type Step,
} from "./review-form";

export type ReviewView = "new" | Exclude<Step, "summary">;

const capitalized = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

function ReviewRow(props: { review: Review }) {
  const state = useContext(AppStateContext);
  const navigate = useNavigate();
  const working = () =>
    !!state.data.conversations.statuses()?.[props.review.id]?.working;
  return (
    <UnstyledButton
      onClick={() => navigate(`/c/${props.review.id}`)}
      class="flex w-full cursor-default items-center gap-2 rounded-xl px-2 py-2 text-start outline-none transition-hover hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/30 pointer-coarse:min-h-11"
    >
      <Show
        when={working()}
        fallback={<ScanSearch class="shrink-0 text-muted-foreground" />}
      >
        <Spinner />
        <span class="sr-only">Working: </span>
      </Show>
      <span class="flex min-w-0 flex-1 flex-col">
        <span class="truncate text-sm">
          {capitalized(targetHint(props.review.target))}
        </span>
        <Show when={props.review.reports > 0}>
          <span class="text-xs text-muted-foreground">
            {props.review.reports === 1
              ? "Reported"
              : `${props.review.reports} reports`}
          </span>
        </Show>
      </span>
      <span class="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
        {age(props.review.createdAt, state.now())}
      </span>
    </UnstyledButton>
  );
}

/** The open conversation's reviews, and a new one stacked over them. */
export function ReviewsPanel() {
  const conversation = useContext(ConversationContext);
  const { panel: rightPanel } = useContext(AppStateContext);
  /** The `/review` this view took: it fills in a new review, once. */
  const [request, setRequest] = createSignal<ReviewRequest | undefined>(
    undefined,
    {
      ownedWrite: true,
    },
  );
  const stack = createViewStack<ReviewView>();
  // A request opens a new review over the list, alone.
  createEffect(conversation.reviewRequest.pending, (pending) => {
    if (!pending) return;
    setRequest(conversation.reviewRequest.take());
    stack.clear();
    stack.open("new", "[data-new-review]");
  });
  const form = createReviewForm(request, stack);
  const count = () => conversation.reviews()?.length ?? 0;
  return (
    <ViewStack
      stack={stack}
      class="flex-1"
      onClose={() => rightPanel.close()}
      closeLabel="Close reviews"
      root={
        <>
          <div class="flex h-12 shrink-0 items-center gap-2 border-b border-border ps-4 pe-3">
            <h2 class="text-sm font-medium text-foreground">Reviews</h2>
            <Show when={count()}>
              <Badge>{count()}</Badge>
            </Show>
            <span class="flex-1" />
            <IconButton
              label="Close reviews"
              size="sm"
              onClick={() => rightPanel.close()}
            >
              <X />
            </IconButton>
          </div>
          <div
            data-view-scroll=""
            class="flex min-h-0 flex-1 flex-col gap-2 overflow-auto overscroll-contain p-2"
          >
            <Button
              data-new-review=""
              iconSide="start"
              disabled={!form.git()}
              onClick={() => stack.open("new", "[data-new-review]")}
              class="mx-1 self-start"
            >
              <Plus />
              New review
            </Button>
            <Show when={!form.git()}>
              <p class="px-2 text-xs text-muted-foreground">
                Reviews need a git folder.
              </p>
            </Show>
            <Show
              when={conversation.reviews()}
              fallback={
                <p role="status" class="flex justify-center p-6">
                  <Spinner />
                </p>
              }
            >
              <ul class="flex flex-col gap-px">
                <For
                  each={conversation.reviews()}
                  keyed={(review) => review.id}
                  fallback={
                    <EmptyState
                      icon={<ScanSearch />}
                      title="No reviews yet"
                      description="A review is a new conversation that checks this one's work and reports back."
                    />
                  }
                >
                  {(review) => (
                    <li>
                      <ReviewRow review={review()} />
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </div>
        </>
      }
    >
      {(view): JSX.Element =>
        view === "new" ? (
          <ReviewFormPage form={form} />
        ) : (
          <TargetPicker form={form} step={view} />
        )
      }
    </ViewStack>
  );
}
