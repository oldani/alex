import { useEffect, useRef, useState, type RefObject } from "react";
import { ArrowUp, GitBranch, Paperclip, Square, X } from "lucide-react";
import type { Workspace } from "@/features/workspace/use-workspace";
import { models, thinkingLevels } from "@/features/workspace/data";
import {
  InputGroup,
  InputGroupTextarea,
  InputGroupAddon,
} from "@/components/ui/input-group";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from "@/components/ui/select";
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

function SettingSelect<T extends string>({
  label,
  value,
  values,
  onChange,
}: {
  label: string;
  value: T;
  values: readonly T[];
  onChange: (value: T) => void;
}) {
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
    >
      <SelectTrigger aria-label={label} size="sm">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {values.map((option) => (
            <SelectItem key={option} value={option}>
              {option}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
/** Remount per thread (via `key`) to reset the draft. */
export function Composer({
  ws,
  inputRef,
}: {
  ws: Workspace;
  inputRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState("");
  const [attachments, setAttachments] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [branches, setBranches] = useState<string[]>([]);
  const [branch, setBranch] = useState<string | null>(null);
  const loadBranches = !ws.thread && ws.projectId;
  useEffect(() => {
    let active = true;
    setBranches([]);
    setBranch(null);
    if (loadBranches)
      ws.data
        .listBranches(loadBranches)
        .then((rows) => {
          if (!active) return;
          setBranches(rows);
          setBranch(rows[0] ?? null);
        })
        .catch(() => {
          /* The branch picker stays empty; sending still works. */
        });
    return () => {
      active = false;
    };
  }, [loadBranches, ws.data]);
  function attach(files: File[]) {
    setAttachments((previous) => [
      ...new Set([...previous, ...files.map((file) => file.name)]),
    ]);
  }
  async function send() {
    const text = draft.trim();
    if (!text || ws.running || pending) return;
    setPending(true);
    const sent = await ws.send({
      text,
      attachments,
      branch: ws.thread ? null : branch,
    });
    setPending(false);
    if (sent) {
      setDraft("");
      setAttachments([]);
    }
  }
  return (
    <div data-composer className="w-full min-w-0">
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
                placeholder="Ask Alex to build, fix, or explore…"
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
                  <SettingSelect
                    label="Agent model"
                    value={ws.model}
                    values={models}
                    onChange={ws.setModel}
                  />
                  <SettingSelect
                    label="Thinking level"
                    value={ws.thinking}
                    values={thinkingLevels}
                    onChange={ws.setThinking}
                  />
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
                      disabled={!draft.trim() || pending}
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
      {ws.project && !ws.thread && branch && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>Current checkout</span>
          <div className="flex items-center gap-1">
            <GitBranch className="size-3.5" />
            <SettingSelect
              label="Git branch"
              value={branch}
              values={branches}
              onChange={setBranch}
            />
          </div>
        </div>
      )}
    </div>
  );
}
