import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { NEW_DRAFT, useComposerText } from "@/features/composer/composer-text";
import {
  sentDraft,
  useServerDraft,
} from "@/features/composer/use-server-draft";
import { ArrowUp, AudioLines, GitBranch, MessageSquare, X } from "lucide-react";
import { HandsFreeDock } from "@/components/hands-free-dock";
import { useComposerVoice } from "@/features/voice/hands-free-provider";
import { BranchTreePicker } from "@/components/branch-tree";
import { ComposerInput } from "@/components/composer-input";
import { ComposerUsage } from "@/components/composer-usage";
import type { ResourcesState } from "@/features/composer/use-resources";
import type { ResourceSource } from "@plugins/resources/contract";
import type { ActiveConversation } from "@/features/conversations/use-active-conversation";
import type { ModelChoice } from "@/features/conversations/use-model-choice";
import type { SendMode } from "@/features/conversations/commands";
import { useReplicaState } from "@/features/conversations/use-conversation";
import { queue, textOf } from "@/features/conversations/selectors";
import { useProjectGit } from "@/features/projects/use-project-git";
import { useFolderFiles } from "@/features/files/use-folder-files";
import { ModelThinkingPicker } from "@/components/model-thinking-picker";
import type { ReviewComment } from "@plugins/chat/contract";
import { useComments } from "@/features/files/comments-context";
import {
  commentLocation,
  commentsMessage,
  MAX_MESSAGE,
  onUncommitted,
  type SentComments,
} from "@/features/files/comments";
import { outdatedComments } from "@/features/files/outdated-comments";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
} from "@/components/ui/attachment";
import { type Panel, usePanel } from "@/lib/panel";
import { parseReviewArgs, reviewCommand } from "@/features/reviews/review-args";
import { openReview } from "@/features/reviews/review-store";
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
  footerStart,
  newWorktreeBase,
}: {
  active: ActiveConversation;
  choice: ModelChoice;
  projectId: string | null;
  disabledReason: string;
  send: (
    text: string,
    mode: SendMode,
    comments?: SentComments,
  ) => Promise<boolean>;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onConnect: () => void;
  source: ResourceSource;
  resources: ResourcesState;
  /** Optional controls at the start of the row below the message box. */
  footerStart?: ReactNode;
  /** The base branch when the first message starts a new worktree, which won't have uncommitted changes. */
  newWorktreeBase?: string | undefined;
}) {
  const handsFree = useComposerVoice();
  const [draft, setDraft] = useComposerText(active.id ?? NEW_DRAFT);
  useServerDraft(active.id, active.replica, draft, setDraft);
  const [pending, setPending] = useState(false);
  /** Characters over the message limit at the last send, or 0. */
  const [tooLong, setTooLong] = useState(0);
  const sending = useRef(false);
  // A draft shows the project checkout's git branch; a conversation, its own folder's (a worktree has its own).
  const projectGit = useProjectGit(active.id ? null : projectId);
  const files = useFolderFiles();
  const git = active.id
    ? {
        status: files.repo
          ? {
              branch: files.repo.branch,
              head: files.repo.head?.slice(0, 7) ?? "",
              dirty: files.changes.length > 0,
            }
          : undefined,
        error: undefined,
        refresh: () => {},
      }
    : projectGit;
  const { replica, running } = active;
  const commentsState = useComments();
  const { open: openPanel } = usePanel();
  // Comments a message still being sent carries stay out of the tray: they go with that message.
  const inFlight = new Set(
    active.pending.flatMap(
      (message) => message.comments?.map((c) => c.id) ?? [],
    ),
  );
  const comments = (commentsState?.comments ?? []).filter(
    (c) => !inFlight.has(c.id),
  );
  const inbox = useReplicaState(replica, (s) => s.view?.docs["pi.inbox"]);
  const stats = useReplicaState(replica, (s) => s.stats);
  const contextTokens = useReplicaState(
    replica,
    (s) => s.context?.contextTokens ?? 0,
  );
  // A message sent from here shows as an outgoing message until the server shows it, not in the queue too.
  const queued = queue(inbox).filter(
    (item) => !active.pendingSubmissions.has(String(item.id)),
  );
  // Spend is the whole conversation's, over every branch; context is the current branch's.
  const totals = stats ?? { tokens: 0, cost: 0 };
  const context = {
    tokens: contextTokens,
    percent: choice.selectedModel
      ? (contextTokens / choice.selectedModel.contextWindow) * 100
      : 0,
  };
  /** Opens the review dialog for this conversation, filled in from `/review`'s arguments. */
  function review(args: string) {
    if (active.id) openReview({ parent: active.id, ...parseReviewArgs(args) });
  }
  async function send(mode: SendMode = "steer") {
    // `/tree` and `/review` run in the page, also after their menu was dismissed.
    if (draft.trim() === "/tree" && active.id && !active.starting) {
      setDraft("");
      active.openTree();
      return;
    }
    const args = reviewCommand(draft);
    if (args !== undefined && active.id && !active.starting) {
      setDraft("");
      review(args);
      return;
    }
    if (
      (!draft.trim() && !comments.length) ||
      sending.current ||
      disabledReason
    )
      return;
    sending.current = true;
    setPending(true);
    try {
      const sent = comments.length
        ? { comments, outdated: await outdatedComments(files, comments) }
        : undefined;
      // The server takes at most a million characters: say how much to remove, and keep the draft and comments.
      const over = sent
        ? commentsMessage(draft, sent.comments, sent.outdated).length -
          MAX_MESSAGE
        : 0;
      setTooLong(Math.max(0, over));
      if (over > 0) return;
      // Templates and skills expand on the backend; the transcript shows the expanded message.
      if (await submit(draft, mode, sent)) {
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
              <span className="min-w-0 flex-1 truncate text-base">
                {textOf(item.content)}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Withdraw queued message"
                onClick={() => void active.withdraw(String(item.id))}
              >
                <X className="size-4.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {choice.modelsError && (
        <p role="alert" className="mb-3 text-base">
          {choice.modelsError}{" "}
          <Button variant="outline" onClick={choice.reloadModels}>
            Try again
          </Button>
        </p>
      )}
      {disabledReason && (
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <p role="status" className="text-base text-muted-foreground">
            {disabledReason}
          </p>
          {!choice.modelsLoading && choice.models.length === 0 && (
            <Button variant="outline" onClick={onConnect}>
              Connect provider
            </Button>
          )}
        </div>
      )}
      <BranchSwitch active={active} />
      {active.id && (
        <BranchTreePicker
          conversation={active.id}
          title={active.conversation?.title ?? ""}
          open={active.treeOpen}
          onClose={active.closeTree}
          pick={active.pick}
          anchor={inputRef}
        />
      )}
      {handsFree.phase && (
        <HandsFreeDock
          {...handsFree}
          phase={handsFree.phase}
          typeInstead={() => {
            handsFree.off();
            requestAnimationFrame(() => inputRef.current?.focus());
          }}
        />
      )}
      {comments.length > 0 && !handsFree.phase && (
        <CommentTray
          comments={comments}
          open={openPanel}
          remove={(id) => commentsState?.remove(id)}
        />
      )}
      {tooLong > 0 && (
        <p role="alert" className="mb-2 text-sm text-destructive">
          This message is {tooLong.toLocaleString()} characters too long. Remove
          some comments or shorten them.
        </p>
      )}
      {newWorktreeBase && onUncommitted(comments, files.changes) && (
        <p className="mb-2 text-sm text-muted-foreground">
          Some comments are on uncommitted changes. The new worktree starts from{" "}
          {newWorktreeBase} and won't have them.
        </p>
      )}
      {/* Hidden, not unmounted, while the dock replaces it: the draft and the input's anchors stay. */}
      <form
        hidden={Boolean(handsFree.phase)}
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
                {...(comments.length && !draft
                  ? { placeholder: "Add a note to your comments (optional)" }
                  : {})}
                value={draft}
                onChange={setDraft}
                onCommand={
                  active.id && !active.starting
                    ? (name, args) =>
                        name === "tree" ? active.openTree() : review(args)
                    : undefined
                }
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
                  <ModelThinkingPicker
                    models={choice.models}
                    value={choice.selectedModel}
                    thinking={choice.thinking}
                    thinkingFor={choice.thinkingFor}
                    onChange={choice.choose}
                    returnFocus={inputRef}
                    triggerRef={choice.modelPickerTrigger}
                    triggerClassName="text-base"
                  />
                  <Button
                    type="button"
                    variant={handsFree.on ? "secondary" : "ghost"}
                    size="icon-sm"
                    className="rounded-full pointer-coarse:size-11"
                    aria-label="Hands-free"
                    title="Hands-free"
                    aria-pressed={handsFree.on}
                    onClick={handsFree.toggle}
                  >
                    <AudioLines className="size-4.5" />
                  </Button>
                  <Button
                    type="submit"
                    size="icon-sm"
                    className="rounded-full pointer-coarse:size-11"
                    aria-label={running ? "Steer" : "Send"}
                    disabled={
                      (!draft.trim() && !comments.length) ||
                      pending ||
                      !!disabledReason
                    }
                    aria-busy={pending}
                  >
                    {pending ? <Spinner /> : <ArrowUp className="size-4.5" />}
                  </Button>
                </div>
              </InputGroupAddon>
            </InputGroup>
          </Field>
        </FieldGroup>
      </form>
      <div className="mt-2 mb-3 flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          {footerStart}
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
                    variant="link"
                    size="sm"
                    className="ml-auto min-w-0 max-w-[45%] text-muted-foreground pointer-coarse:min-h-11"
                    aria-label="Current git branch (read only)"
                  />
                }
              >
                <GitBranch className="size-4.5" data-icon="inline-start" />
                <span className="truncate">
                  {git.status.branch ?? `Detached · ${git.status.head}`}
                  {git.status.dirty && " ●"}
                </span>
              </TooltipTrigger>
              <TooltipContent>
                Switch branches in your terminal for now
              </TooltipContent>
            </Tooltip>
          )}
        </div>
        <ComposerUsage model={choice.model} />
      </div>
      {git.error && (
        <p role="status" className="mb-2 text-xs text-muted-foreground">
          {git.error}
        </p>
      )}
    </div>
  );
}

/**
 * A switch whose transcript hasn't loaded: the previous branch's messages stay shown, so say they are stale, after a
 * moment (a quick switch shows nothing), and offer to try again when the new branch fails to load.
 */
function BranchSwitch({ active }: { active: ActiveConversation }) {
  const { replica } = active;
  const switching = useReplicaState(replica, (s) => s.switching);
  const [slow, setSlow] = useState(false);
  const pending = !!switching;
  useEffect(() => {
    setSlow(false);
    if (!pending) return;
    const timer = setTimeout(() => setSlow(true), 250);
    return () => clearTimeout(timer);
  }, [pending]);
  if (!switching) return null;
  if (switching.error)
    return (
      <div
        role="alert"
        className="mb-2 flex min-w-0 items-center gap-2 border py-1 ps-3 pe-1 text-xs"
      >
        <span className="min-w-0 flex-1">
          Couldn't open the branch; the messages shown are the previous
          branch's. {switching.error}
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => replica?.retrySwitch()}
        >
          Try again
        </Button>
      </div>
    );
  return slow ? (
    <p
      role="status"
      className="mb-2 flex items-center gap-2 text-xs text-muted-foreground"
    >
      <Spinner />
      Opening the branch…
    </p>
  ) : null;
}

/** Where a comment was made, to open it again in the panel. */
function sourceOf(comment: ReviewComment): Panel {
  if (comment.view === "file") return { view: "files", path: comment.path };
  if (comment.commit)
    return { view: "commit", hash: comment.commit, path: comment.path };
  return {
    view: "changes",
    path: comment.path,
    ...(comment.stage ? { stage: comment.stage } : {}),
  };
}
const preview = (text: string) =>
  text.length > 60 ? `${text.slice(0, 59)}…` : text;
/** The comments the next message carries; a tap opens one where it was made. */
function CommentTray({
  comments,
  open,
  remove,
}: {
  comments: readonly ReviewComment[];
  open: (panel: Panel) => void;
  remove: (id: string) => void;
}) {
  return (
    <AttachmentGroup role="list" aria-label="Review comments" className="mb-2">
      {comments.map((comment) => {
        const location = commentLocation(comment);
        return (
          <Attachment
            key={comment.id}
            role="listitem"
            size="sm"
            className="max-w-64 min-w-0"
          >
            <AttachmentTrigger
              aria-label={`Open comment on ${location}`}
              onClick={() => open(sourceOf(comment))}
            />
            <AttachmentMedia>
              <MessageSquare />
            </AttachmentMedia>
            <AttachmentContent>
              <AttachmentTitle dir="rtl" className="text-left">
                <bdi>{location}</bdi>
              </AttachmentTitle>
              <AttachmentDescription>
                {comment.text ? preview(comment.text) : "Cited"}
              </AttachmentDescription>
            </AttachmentContent>
            <AttachmentActions>
              <AttachmentAction
                aria-label={`Remove comment on ${location}`}
                className="pointer-coarse:size-11"
                onClick={() => remove(comment.id)}
              >
                <X />
              </AttachmentAction>
            </AttachmentActions>
          </Attachment>
        );
      })}
    </AttachmentGroup>
  );
}
