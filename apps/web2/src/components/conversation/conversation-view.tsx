import { CircleAlert, MessageSquareOff, X } from "@lucide/solid";
import { useParams } from "@solidjs/router";
import type { UserContent } from "@/data/conversation-view";
import { For, Match, Show, Switch, useContext } from "solid-js";
import { Composer } from "@/components/composer/composer";
import { ContextMeter } from "@/components/composer/context-meter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Spinner } from "@/components/ui/spinner";
import { AppStateContext } from "@/state/app-state";
import { ConversationContext } from "@/state/conversation";
import { textOf } from "@/state/transcript";
import { ReviewBar } from "@/components/reviews/review-bar";
import { parseReviewArgs, reviewCommand } from "@/state/review-form";
import { CommentTray } from "@/components/composer/comment-tray";
import { commentView } from "@/state/comments";
import { UserMessage } from "./messages";
import { ConversationScope } from "./conversation-scope";
import { Transcript } from "./transcript";

function Queue() {
  const conversation = useContext(ConversationContext);
  return (
    <Show when={conversation.queue().length}>
      <ul
        aria-label="Queued messages"
        class="mb-2 flex max-h-36 flex-col gap-px overflow-auto overscroll-contain"
      >
        <For each={conversation.queue()} keyed={(item) => item.id}>
          {(item) => (
            <li class="flex h-8 min-w-0 items-center gap-2 ps-2">
              <Badge>{item().mode === "steer" ? "Steer" : "Follow-up"}</Badge>
              <span class="min-w-0 flex-1 truncate text-sm text-subtle-foreground">
                {textOf(item().content)}
              </span>
              <IconButton
                label="Withdraw queued message"
                size="sm"
                onClick={() => void conversation.withdraw(String(item().id))}
              >
                <X />
              </IconButton>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

/** A branch switch whose transcript can't load yet: the messages shown are the previous branch's. */
function Switching() {
  const conversation = useContext(ConversationContext);
  return (
    <Show when={conversation.chat.switching()}>
      {(switching) => (
        <Show
          when={switching().error}
          fallback={
            <p
              role="status"
              class="mb-2 flex items-center gap-2 text-xs text-muted-foreground"
            >
              <Spinner />
              Opening the branch…
            </p>
          }
        >
          <p
            role="alert"
            class="mb-2 flex items-center gap-2 rounded-2xl bg-removed-muted px-3 py-1.5 text-xs text-foreground"
          >
            <span class="min-w-0 flex-1">
              Couldn't open the branch; these are the previous branch's
              messages. {switching().error}
            </span>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => conversation.chat.retry()}
            >
              Try again
            </Button>
          </p>
        </Show>
      )}
    </Show>
  );
}

/** A conversation this page is starting: its first message, sending, until the conversation exists. */
function Starting(props: { content: UserContent }) {
  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <div class="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-2 px-4 pt-6 md:px-6">
        <UserMessage
          item={{
            kind: "user",
            key: "starting",
            content: props.content,
            outgoing: "sending",
          }}
        />
        <p
          role="status"
          class="flex h-7 items-center gap-2 px-2 text-sm text-muted-foreground"
        >
          <Spinner />
          Starting the conversation…
        </p>
      </div>
    </div>
  );
}

/** `/c/:id`: the conversation, or its first message while this page starts it. */
export function ConversationView() {
  const state = useContext(AppStateContext);
  const params = useParams<{ id: string }>();
  return (
    <Show
      when={state.draft.starting(params.id)}
      fallback={
        <ConversationScope>
          <ConversationPage />
        </ConversationScope>
      }
    >
      {(sent) => <Starting content={sent().input.content} />}
    </Show>
  );
}

/** The transcript and its composer. */
function ConversationPage() {
  const state = useContext(AppStateContext);
  const { panel: rightPanel } = state;
  const conversation = useContext(ConversationContext);
  const chat = conversation.chat;
  // `/tree` opens the branch picker; `/review` opens a new review in the right column, filled in from its
  // arguments. In a review conversation `/review` is plain text.
  const runCommand = (name: string, args: string) => {
    if (name === "tree") {
      state.dialogs.openBranches();
      return true;
    }
    if (name !== "review" || conversation.review() !== null) return false;
    conversation.reviewRequest.send(parseReviewArgs(args));
    rightPanel.show({ kind: "reviews" });
    return true;
  };
  return (
    <Switch>
      <Match when={conversation.row() === null || chat.status() === "ended"}>
        <EmptyState
          class="flex-1"
          icon={<MessageSquareOff />}
          title="Conversation not found"
          description="It was deleted, or the link is wrong."
        />
      </Match>
      <Match when={chat.status() === "failed" && !chat.meta()}>
        <EmptyState
          class="flex-1"
          icon={<CircleAlert />}
          title="This conversation didn't open"
          description={chat.error()}
        >
          <Button class="mt-3" onClick={() => void conversation.retryWorker()}>
            Retry
          </Button>
        </EmptyState>
      </Match>
      <Match when={!chat.meta()}>
        <div role="status" class="flex flex-1 items-center justify-center">
          <Spinner />
          <span class="sr-only">Opening the conversation…</span>
        </div>
      </Match>
      <Match when={true}>
        <div class="flex min-h-0 flex-1 flex-col">
          <Show when={conversation.review()}>
            {(review) => <ReviewBar review={review()} />}
          </Show>
          <Transcript />
          <div class="mx-auto w-full max-w-3xl shrink-0 px-4 pb-4 pb-safe md:px-6">
            <Switching />
            <Composer
              draft={conversation.text()}
              onDraftChange={(text) => conversation.setText(text)}
              sendableBlank={conversation.tray().length > 0}
              placeholder={
                conversation.tray().length
                  ? "Add a note to your comments (optional)"
                  : conversation.running()
                    ? "Steer Alex, or press ⌥↵ to queue a follow-up"
                    : "Reply to Alex"
              }
              onCommand={runCommand}
              send={(text, mode) => {
                const args = reviewCommand(text);
                const ran =
                  text.trim() === "/tree"
                    ? runCommand("tree", "")
                    : args !== undefined && runCommand("review", args);
                if (ran) {
                  conversation.setText("");
                  return Promise.resolve({ ok: true as const });
                }
                // Send stays busy while the comments are checked: no second send meanwhile.
                return conversation
                  .sendWithComments(text, mode)
                  .then(() => ({ ok: true as const }));
              }}
              disabledReason={conversation.disabledReason()}
              error={conversation.error()}
              models={conversation.models}
              branch={conversation.branch()}
              onFocus={() => conversation.refreshCheckout()}
              running={conversation.running()}
              onStop={() => void conversation.stop()}
              tools={
                <Show when={conversation.usage()}>
                  {(usage) => (
                    <ContextMeter
                      usage={usage()}
                      spend={conversation.spend()}
                    />
                  )}
                </Show>
              }
              above={
                <>
                  <Queue />
                  <CommentTray
                    comments={conversation.tray()}
                    onRemove={(id) => conversation.comments.remove(id)}
                    onOpen={(comment) => {
                      state.panel.reveal(
                        `conversation:${conversation.id}`,
                        commentView(comment),
                      );
                    }}
                  />
                </>
              }
              completions={conversation.completions}
              ref={(api) => state.composer.register(api)}
            />
          </div>
        </div>
      </Match>
    </Switch>
  );
}
