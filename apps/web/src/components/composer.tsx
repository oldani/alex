import { useEffect, useRef, useState, type RefObject } from "react";
import { NEW_DRAFT, useComposerText } from "@/features/composer/composer-text";
import {
  sentDraft,
  useServerDraft,
} from "@/features/composer/use-server-draft";
import { ArrowUp, GitBranch, GitBranchPlus, X } from "lucide-react";
import { BranchTreePicker } from "@/components/branch-tree";
import { ComposerInput } from "@/components/composer-input";
import type { ResourcesState } from "@/features/composer/use-resources";
import type { ResourceSource } from "@plugins/resources/contract";
import type { ActiveConversation } from "@/features/conversations/use-active-conversation";
import type { ModelChoice } from "@/features/conversations/use-model-choice";
import type { SendMode } from "@/features/conversations/commands";
import { useReplicaState } from "@/features/conversations/use-conversation";
import { queue, textOf } from "@/features/conversations/selectors";
import { useProjectGit } from "@/features/projects/use-project-git";
import { ModelThinkingPicker } from "@/components/model-thinking-picker";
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
  send: (text: string, mode: SendMode) => Promise<boolean>;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onConnect: () => void;
  source: ResourceSource;
  resources: ResourcesState;
}) {
  const [draft, setDraft] = useComposerText(active.id ?? NEW_DRAFT);
  useServerDraft(active.id, active.replica, draft, setDraft);
  const [pending, setPending] = useState(false);
  const sending = useRef(false);
  const git = useProjectGit(projectId);
  const { replica, running } = active;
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
  async function send(mode: SendMode = "steer") {
    // `/tree` runs in the page, also after its menu was dismissed.
    if (draft.trim() === "/tree" && active.id && !active.starting) {
      setDraft("");
      active.openTree();
      return;
    }
    if (!draft.trim() || sending.current || disabledReason) return;
    sending.current = true;
    setPending(true);
    try {
      // Templates and skills expand on the backend; the transcript shows the expanded message.
      if (await submit(draft, mode)) {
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
      <BranchSwitch active={active} />
      {active.branchBar && (
        <div
          role="status"
          className="mb-2 flex min-w-0 items-center gap-2 border bg-muted/40 py-1 ps-3 pe-1 text-xs"
        >
          <GitBranchPlus className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate">
            Branched from{" "}
            <span className="font-medium">{branchLabel(active)}</span>
          </span>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="ms-auto pointer-coarse:size-9"
                  aria-label="Back to the previous branch"
                  onClick={() => void active.cancelBranch()}
                />
              }
            >
              <X />
            </TooltipTrigger>
            <TooltipContent>Back to the previous branch</TooltipContent>
          </Tooltip>
        </div>
      )}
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
                onCommand={
                  active.id && !active.starting ? active.openTree : undefined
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
                  />
                  <Button
                    type="submit"
                    size="icon-sm"
                    className="rounded-full"
                    aria-label={running ? "Steer" : "Send"}
                    disabled={!draft.trim() || pending || !!disabledReason}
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

/** The Cancel bar's branch label: the picked message, or the title for the original branch. */
function branchLabel(active: ActiveConversation) {
  const branch = active.branchBar?.branch;
  const label = active.branches?.branches.find((b) => b.id === branch)?.label;
  return label ?? active.conversation?.title ?? "";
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
