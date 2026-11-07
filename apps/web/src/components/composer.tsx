import { useRef, useState, type RefObject } from "react";
import { useProjectGit } from "@/features/projects/use-project-git";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";
import { ArrowUp, GitBranch, Paperclip, Square, X } from "lucide-react";
import type { Workspace } from "@/features/workspace/use-workspace";
import { ModelPicker, ThinkingPicker } from "@/components/model-picker";
import {
  InputGroup,
  InputGroupTextarea,
  InputGroupAddon,
} from "@/components/ui/input-group";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  Attachment,
  AttachmentContent,
  AttachmentTitle,
  AttachmentActions,
  AttachmentAction,
} from "@/components/ui/attachment";
import { Field, FieldGroup } from "@/components/ui/field";

/** Remount per conversation (via `key`) to reset the draft. */
export function Composer({
  ws,
  inputRef,
  onConnect,
}: {
  ws: Workspace;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onConnect: () => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState("");
  const [attachments, setAttachments] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const git = useProjectGit(ws.thread ? null : ws.projectId);
  function attach(files: File[]) {
    setAttachments((previous) => [
      ...new Set([...previous, ...files.map((file) => file.name)]),
    ]);
  }
  async function send() {
    const text = draft.trim();
    if (!text || !ws.model || ws.project?.missing || ws.running || pending)
      return;
    setPending(true);
    const sent = await ws.send({
      text,
      attachments,
    });
    setPending(false);
    if (sent) {
      setDraft("");
      setAttachments([]);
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
      {ws.modelsError ? (
        <p role="alert" className="mb-3 text-sm">
          {ws.modelsError}{" "}
          <Button variant="outline" onClick={ws.reloadModels}>
            Try again
          </Button>
        </p>
      ) : ws.modelsLoading ? (
        <p role="status" className="mb-3 text-sm text-muted-foreground">
          Loading models…
        </p>
      ) : (
        !ws.model && (
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <p className="text-sm text-muted-foreground">
              Connect a provider to start
            </p>
            <Button variant="outline" onClick={onConnect}>
              Connect provider
            </Button>
          </div>
        )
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
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          attach(Array.from(event.dataTransfer.files));
        }}
      >
        <FieldGroup>
          <Field>
            {/* A disabled Send button must not fade the still-editable composer. */}
            <InputGroup className="has-disabled:opacity-100">
              {attachments.length > 0 && (
                <InputGroupAddon align="block-start" className="flex-wrap">
                  {attachments.map((name) => (
                    <Attachment key={name} size="xs" state="done">
                      <AttachmentContent>
                        <AttachmentTitle>{name}</AttachmentTitle>
                      </AttachmentContent>
                      <AttachmentActions>
                        <AttachmentAction
                          type="button"
                          aria-label={`Remove ${name}`}
                          onClick={() =>
                            setAttachments((rows) =>
                              rows.filter((row) => row !== name),
                            )
                          }
                        >
                          <X />
                        </AttachmentAction>
                      </AttachmentActions>
                    </Attachment>
                  ))}
                </InputGroupAddon>
              )}
              <InputGroupTextarea
                ref={inputRef}
                aria-label="Message Alex"
                disabled={!ws.model}
                placeholder={
                  ws.model
                    ? "Ask Alex to build, fix, or explore…"
                    : "Connect a provider to start"
                }
                className="min-h-24"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onPaste={(event) => {
                  if (event.clipboardData.files.length) {
                    event.preventDefault();
                    attach(Array.from(event.clipboardData.files));
                  }
                }}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    !event.shiftKey &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
                enterKeyHint="send"
              />
              <InputGroupAddon align="block-end" className="flex-wrap gap-2">
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Attach files"
                  disabled={!ws.model}
                  onClick={() => fileInput.current?.click()}
                >
                  <Paperclip />
                </Button>
                <input
                  ref={fileInput}
                  type="file"
                  multiple
                  hidden
                  aria-label="Files to attach"
                  onChange={(event) => {
                    attach(Array.from(event.target.files ?? []));
                    event.target.value = "";
                  }}
                />
                <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
                  {ws.model && (
                    <ModelPicker
                      models={ws.models}
                      value={ws.model}
                      onChange={(next) => {
                        if (next) ws.setModel(next);
                      }}
                    />
                  )}
                  {ws.thinkingLevels.some((level) => level !== "off") && (
                    <ThinkingPicker
                      value={ws.thinking}
                      levels={ws.thinkingLevels}
                      onChange={ws.setThinking}
                    />
                  )}
                  {ws.running ? (
                    <Button
                      type="button"
                      size="icon-sm"
                      aria-label="Stop generation"
                      onClick={ws.stop}
                    >
                      <Square />
                    </Button>
                  ) : (
                    <Button
                      type="submit"
                      size="icon-sm"
                      aria-label="Send message"
                      disabled={
                        !ws.model ||
                        ws.project?.missing ||
                        !draft.trim() ||
                        pending
                      }
                      aria-busy={pending}
                    >
                      {pending ? <Spinner /> : <ArrowUp />}
                    </Button>
                  )}
                </div>
              </InputGroupAddon>
            </InputGroup>
          </Field>
        </FieldGroup>
      </form>
      {git.status && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>Current checkout</span>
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
              {git.status.dirty && (
                <span role="img" aria-label="Uncommitted changes">
                  ●
                </span>
              )}
            </TooltipTrigger>
            <TooltipContent>
              Switch branches in your terminal for now
            </TooltipContent>
          </Tooltip>
        </div>
      )}
      {git.error && (
        <p role="status" className="mt-2 text-xs text-muted-foreground">
          {git.error}
        </p>
      )}
    </div>
  );
}
