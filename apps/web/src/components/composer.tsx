import { useLocation } from "wouter";
import type { SentDraft } from "@plugins/chat/contract";
import { useReview } from "@/features/files/review-context";
import { reviewMessage, commentLocation } from "@/features/files/review";
import { filePath } from "@/features/files/routes";
import { useRef, useState, type RefObject } from "react";
import { NEW_DRAFT, useComposerText } from "@/features/composer/composer-text";
import {
  sentDraft,
  useServerDraft,
} from "@/features/composer/use-server-draft";
import { ArrowUp, GitBranch, Square, X } from "lucide-react";
import { ComposerInput } from "@/components/composer-input";
import type { ResourcesState } from "@/features/composer/use-resources";
import type { ResourceSource } from "@plugins/resources/contract";
import type { ActiveConversation } from "@/features/conversations/use-active-conversation";
import type { ModelChoice } from "@/features/conversations/use-model-choice";
import type { SendMode } from "@/features/conversations/commands";
import { useReplicaState } from "@/features/conversations/use-conversation";
import { queue, textOf, usageTotals } from "@/features/conversations/selectors";
import { useProjectGit } from "@/features/projects/use-project-git";
import { ModelPicker, ThinkingPicker } from "@/components/model-picker";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import { Field, FieldGroup } from "@/components/ui/field";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";

/**
 * The message box with its model/thinking pickers, queue, and footer. `send` returns whether the
 * message was accepted; `disabledReason` blocks sending with a visible explanation.
 */
export function Composer({
  active,
  choice,
  projectId,
  disabledReason,
  send: submit,
  inputRef,
  onConnect,
  source,
  resources,
}: {
  active: ActiveConversation;
  choice: ModelChoice;
  projectId: string | null;
  disabledReason: string;
  send: (text: string, mode: SendMode, draft: SentDraft) => Promise<boolean>;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onConnect: () => void;
  source: ResourceSource;
  resources: ResourcesState;
}) {
  const review = useReview();
  const comments = review?.comments ?? [];
  const [, navigate] = useLocation();
  const [draft, setDraft] = useComposerText(active.id ?? NEW_DRAFT);
  useServerDraft(active.id, active.replica, draft, setDraft);
  const [pending, setPending] = useState(false);
  const sending = useRef(false);
  const git = useProjectGit(projectId);
  const { replica, running } = active;
  const inbox = useReplicaState(replica, (s) => s.view?.docs["pi.inbox"]);
  const usage = useReplicaState(replica, (s) => s.view?.docs["pi.usage"]);
  const stats = useReplicaState(replica, (s) => s.stats);
  // A message sent from here shows as an outgoing message until the server shows it, not in the queue too.
  const queued = queue(inbox).filter(
    (item) => !active.pendingSubmissions.has(String(item.id)),
  );
  const totals = usageTotals(usage);
  const context = {
    tokens: stats?.contextTokens ?? 0,
    percent: choice.selectedModel
      ? ((stats?.contextTokens ?? 0) / choice.selectedModel.contextWindow) * 100
      : 0,
  };
  async function send(mode: SendMode = "steer") {
    if (
      (!draft.trim() && !comments.length) ||
      sending.current ||
      disabledReason
    )
      return;
    sending.current = true;
    setPending(true);
    try {
      // Templates and skills expand on the backend; the transcript shows the expanded message.
      if (
        await submit(reviewMessage(draft, comments), mode, {
          text: draft,
          comments: comments.map((c) => c.id),
        })
      ) {
        if (active.id) sentDraft(active.id);
        setDraft("");
      }
    } finally {
      sending.current = false;
      setPending(false);
    }
  }
  return (
    <div
      data-composer
      className="w-full min-w-0"
      onFocusCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          git.refresh();
          resources.refresh();
        }
      }}
    >
      {queued.length > 0 && (
        <ul
          aria-label="Queued messages"
          className="mb-3 flex max-h-36 flex-col gap-2 overflow-y-auto overscroll-contain"
        >
          {queued.map((item) => (
            <li key={item.id} className="flex min-w-0 items-center gap-2">
              <Badge variant="secondary">
                {item.mode === "steer" ? "Steer" : "Follow-up"}
              </Badge>
              <span className="min-w-0 flex-1 truncate text-sm">
                {textOf(item.content)}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Withdraw queued message"
                onClick={() => void active.withdraw(String(item.id))}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {choice.modelsError && (
        <p role="alert" className="mb-3 text-sm">
          {choice.modelsError}{" "}
          <Button variant="outline" onClick={choice.reloadModels}>
            Try again
          </Button>
        </p>
      )}
      {disabledReason && (
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <p role="status" className="text-sm text-muted-foreground">
            {disabledReason}
          </p>
          {!choice.modelsLoading && choice.models.length === 0 && (
            <Button variant="outline" onClick={onConnect}>
              Connect provider
            </Button>
          )}
        </div>
      )}
      {review?.error && (
        <p role="alert" className="mb-3 text-sm text-destructive">
          {review.error}
        </p>
      )}
      {comments.length > 0 && (
        <ul aria-label="Review comments" className="mb-3 flex flex-wrap gap-2">
          {comments.map((comment) => (
            <li
              key={comment.id}
              className="flex min-w-0 items-center rounded-md border"
            >
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 min-w-0"
                title={comment.text}
                onClick={() => {
                  if (active.id)
                    navigate(filePath(active.id, comment.path, comment.start));
                }}
              >
                <span className="truncate">{commentLocation(comment)}</span>
                {review?.outdatedIds.has(comment.id) && (
                  <Badge variant="secondary">Outdated</Badge>
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 min-w-11"
                aria-label={`Remove comment on ${commentLocation(comment)}`}
                onClick={() => review?.remove(comment.id)}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <FieldGroup>
          <Field>
            <InputGroup className="h-auto has-disabled:opacity-100">
              <ComposerInput
                inputRef={inputRef}
                disabled={pending}
                value={draft}
                onChange={setDraft}
                source={source}
                resources={resources.resources}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === "Escape" && running) {
                    event.preventDefault();
                    void active.stop();
                  }
                  if (
                    event.key === "Enter" &&
                    !event.shiftKey &&
                    !event.metaKey &&
                    !event.ctrlKey
                  ) {
                    event.preventDefault();
                    void send(event.altKey ? "followUp" : "steer");
                  }
                }}
              />
              <InputGroupAddon align="block-end" className="flex-wrap gap-2">
                <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
                  <ModelPicker
                    models={choice.models}
                    value={choice.model}
                    onChange={choice.setModel}
                  />
                  {(!choice.selectedModel ||
                    choice.thinkingLevels.some((level) => level !== "off")) && (
                    <ThinkingPicker
                      value={choice.thinking}
                      levels={choice.thinkingLevels}
                      disabled={!choice.selectedModel}
                      onChange={choice.setThinking}
                    />
                  )}
                  {running && (
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label="Stop run"
                      onClick={() => void active.stop()}
                    >
                      <Square />
                    </Button>
                  )}
                  <Button
                    type="submit"
                    size="icon-sm"
                    className="rounded-full"
                    aria-label={running ? "Steer" : "Send"}
                    disabled={
                      (!draft.trim() && !comments.length) ||
                      pending ||
                      !!disabledReason
                    }
                    aria-busy={pending}
                  >
                    {pending ? <Spinner /> : <ArrowUp />}
                  </Button>
                </div>
              </InputGroupAddon>
            </InputGroup>
          </Field>
        </FieldGroup>
      </form>
      <div className="mt-2 mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {active.id && (
          <>
            <span>{totals.tokens.toLocaleString()} tokens</span>
            <span>${totals.cost.toFixed(3)}</span>
            <label className="flex items-center gap-2">
              <progress
                aria-label="Context used"
                max={100}
                value={Math.min(100, context.percent)}
                className="h-1 w-16"
              />
              {context.percent.toFixed(0)}% context
            </label>
          </>
        )}
        {git.status && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label="Current git branch (read only)"
                />
              }
            >
              <GitBranch data-icon="inline-start" />
              {git.status.branch ?? `Detached · ${git.status.head}`}
              {git.status.dirty && " ●"}
            </TooltipTrigger>
            <TooltipContent>
              Switch branches in your terminal for now
            </TooltipContent>
          </Tooltip>
        )}
      </div>
      {git.error && (
        <p role="status" className="mb-2 text-xs text-muted-foreground">
          {git.error}
        </p>
      )}
    </div>
  );
}
