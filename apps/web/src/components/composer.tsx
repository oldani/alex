import { useEffect, useRef, useState, type RefObject } from "react";
import { ArrowUp, ChevronDown, GitBranch, Square, X } from "lucide-react";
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
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";

function readDraft(key: string) {
  try {
    return sessionStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}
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
  const storageKey = `alex.draft:${active.id ?? `new:${projectId ?? "none"}`}`;
  const [draft, setDraft] = useState(() => readDraft(storageKey));
  const [pending, setPending] = useState(false);
  const sending = useRef(false);
  const git = useProjectGit(projectId);
  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, draft);
    } catch {
      /* Private browsing/storage quota: keep the in-memory draft. */
    }
  }, [storageKey, draft]);
  const { replica, running } = active;
  const inbox = useReplicaState(replica, (s) => s.view?.docs["pi.inbox"]);
  const usage = useReplicaState(replica, (s) => s.view?.docs["pi.usage"]);
  const stats = useReplicaState(replica, (s) => s.stats);
  const queued = queue(inbox);
  const totals = usageTotals(usage);
  const context = {
    tokens: stats?.contextTokens ?? 0,
    percent: choice.selectedModel
      ? ((stats?.contextTokens ?? 0) / choice.selectedModel.contextWindow) * 100
      : 0,
  };
  function clearDraft() {
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      /* Drafts remain usable without browser storage. */
    }
    setDraft("");
  }
  async function send(mode: SendMode = "steer") {
    if (!draft.trim() || sending.current || disabledReason) return;
    sending.current = true;
    setPending(true);
    try {
      // Templates and skills expand on the backend; the transcript shows the expanded message.
      if (await submit(draft, mode)) clearDraft();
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
          {!choice.modelsLoading && !choice.selectedModel && (
            <Button variant="outline" onClick={onConnect}>
              Connect provider
            </Button>
          )}
        </div>
      )}
      {choice.fallback && (
        <p role="status" className="mb-3 text-sm text-muted-foreground">
          Your default model is unavailable. Using {choice.selectedModel?.name}.
        </p>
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
                    onChange={(next) => {
                      if (next) choice.setModel(next);
                    }}
                  />
                  {choice.thinkingLevels.some((level) => level !== "off") && (
                    <ThinkingPicker
                      value={choice.thinking}
                      levels={choice.thinkingLevels}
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
                    size="sm"
                    disabled={!draft.trim() || pending}
                    aria-busy={pending}
                  >
                    {pending ? (
                      <Spinner />
                    ) : (
                      <ArrowUp data-icon="inline-start" />
                    )}
                    {running ? "Steer" : "Send"}
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-sm"
                          aria-label="More send options"
                          disabled={
                            !!disabledReason || !draft.trim() || pending
                          }
                        />
                      }
                    >
                      <ChevronDown />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent>
                      <DropdownMenuGroup>
                        <DropdownMenuItem
                          onClick={() => {
                            void send("followUp");
                          }}
                        >
                          Queue follow-up · Alt+Enter
                        </DropdownMenuItem>
                      </DropdownMenuGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </InputGroupAddon>
            </InputGroup>
          </Field>
        </FieldGroup>
      </form>
      <p id="composer-help" className="mt-2 text-xs text-muted-foreground">
        {running
          ? "Enter to steer · Alt+Enter to queue · Esc to stop"
          : "Enter to send · Shift+Enter for a new line · @ files · / commands"}
      </p>
      <div className="mt-2 mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>
          {choice.selectedModel?.name ?? choice.model?.modelId ?? "No model"} ·{" "}
          {choice.thinking}
        </span>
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
