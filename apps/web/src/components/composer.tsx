import { useEffect, useRef, useState, type RefObject } from "react";
import { ArrowUp, ChevronDown, GitBranch, Square, X } from "lucide-react";
import type { SubmitBody } from "@alex/protocol";
import type { ConversationWorkspace } from "@/features/conversations/use-conversation-workspace";
import {
  contextUsage,
  queue,
  usageTotals,
} from "@/features/conversations/selectors";
import { useProjectGit } from "@/features/projects/use-project-git";
import { ModelPicker, ThinkingPicker } from "@/components/model-picker";
import {
  InputGroup,
  InputGroupTextarea,
  InputGroupAddon,
} from "@/components/ui/input-group";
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
export function Composer({
  ws,
  inputRef,
  onConnect,
}: {
  ws: ConversationWorkspace;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onConnect: () => void;
}) {
  const storageKey = `alex.draft:${ws.conversationId ?? `new:${ws.projectId ?? "none"}`}`;
  const [draft, setDraft] = useState(() => readDraft(storageKey));
  const [pending, setPending] = useState(false);
  const sending = useRef(false);
  const git = useProjectGit(ws.projectId);
  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, draft);
    } catch {
      /* Private browsing/storage quota: keep the in-memory draft. */
    }
  }, [storageKey, draft]);
  const queued = queue(ws.current.view);
  const totals = usageTotals(ws.current.view);
  const entries =
    ws.current.transcript?.items.flatMap((item) =>
      item.kind === "entry" ? [item.entry] : [],
    ) ?? [];
  const context = contextUsage(entries, ws.selectedModel);
  async function send(mode: SubmitBody["mode"] = "steer") {
    if (!draft.trim() || ws.disabledReason || sending.current) return;
    sending.current = true;
    setPending(true);
    try {
      if (await ws.send({ text: draft, mode })) {
        try {
          sessionStorage.removeItem(storageKey);
        } catch {
          /* Drafts remain usable without browser storage. */
        }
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
        if (!event.currentTarget.contains(event.relatedTarget)) git.refresh();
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
                {typeof item.content === "string"
                  ? item.content
                  : item.content
                      .filter((part) => part.type === "text")
                      .map((part) => part.text)
                      .join(" ")}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Withdraw queued message"
                onClick={() => ws.withdraw(String(item.id))}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {ws.modelsError && (
        <p role="alert" className="mb-3 text-sm">
          {ws.modelsError}{" "}
          <Button variant="outline" onClick={ws.reloadModels}>
            Try again
          </Button>
        </p>
      )}
      {ws.disabledReason && (
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <p role="status" className="text-sm text-muted-foreground">
            {ws.disabledReason}
          </p>
          {!ws.modelsLoading && !ws.selectedModel && (
            <Button variant="outline" onClick={onConnect}>
              Connect provider
            </Button>
          )}
        </div>
      )}
      {ws.modelFallback && (
        <p role="status" className="mb-3 text-sm text-muted-foreground">
          Your default model is unavailable. Using {ws.selectedModel?.name}.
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
            <InputGroup className="has-disabled:opacity-100">
              <InputGroupTextarea
                ref={inputRef}
                aria-label="Message Alex"
                aria-describedby="composer-help"
                disabled={!!ws.disabledReason || pending}
                placeholder="Ask Alex to build, fix, or explore…"
                className="max-h-48 min-h-24"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === "Escape" && ws.running) {
                    event.preventDefault();
                    ws.stop();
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
                enterKeyHint="send"
              />
              <InputGroupAddon align="block-end" className="flex-wrap gap-2">
                <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
                  <ModelPicker
                    models={ws.models}
                    value={ws.model}
                    onChange={(next) => {
                      if (next) ws.setModel(next);
                    }}
                  />
                  {ws.thinkingLevels.some((level) => level !== "off") && (
                    <ThinkingPicker
                      value={ws.thinking}
                      levels={ws.thinkingLevels}
                      onChange={ws.setThinking}
                    />
                  )}
                  {ws.running && (
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label="Stop run"
                      onClick={ws.stop}
                    >
                      <Square />
                    </Button>
                  )}
                  <Button
                    type="submit"
                    size="sm"
                    disabled={!!ws.disabledReason || !draft.trim() || pending}
                    aria-busy={pending}
                  >
                    {pending ? (
                      <Spinner />
                    ) : (
                      <ArrowUp data-icon="inline-start" />
                    )}
                    {ws.running ? "Steer" : "Send"}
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
                            !!ws.disabledReason || !draft.trim() || pending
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
        {ws.running
          ? "Enter to steer · Alt+Enter to queue · Esc to stop"
          : "Enter to send · Shift+Enter for a new line"}
      </p>
      <div className="mt-2 mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>
          {ws.selectedModel?.name ?? ws.model?.modelId ?? "No model"} ·{" "}
          {ws.thinking}
        </span>
        {ws.conversationId && (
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
