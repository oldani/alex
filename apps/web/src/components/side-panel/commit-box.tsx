import { createSignal, Show } from "solid-js";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Kbd } from "@/components/ui/kbd";
import { Textarea } from "@/components/ui/textarea";
import { errorText } from "@/lib/errors";
import { shortHash } from "@/state/git-branch-control";

/** The commit message and Commit: what's staged, or every change when nothing is (Commit all). */
export function CommitBox(props: {
  staged: number;
  total: number;
  /** The list stops at the server's cap: the total is a lower bound. */
  capped?: boolean;
  createCommit: (input: {
    message: string;
    all: boolean;
  }) => Promise<{ hash: string }>;
  onCommitted: (hash: string, subject: string) => void;
}) {
  const [message, setMessage] = createSignal("");
  const [error, setError] = createSignal("");
  const [running, setRunning] = createSignal(false);
  const all = () => props.staged === 0;
  const total = () =>
    props.capped ? `${props.total.toLocaleString()}+` : String(props.total);
  const commit = async () => {
    const text = message();
    if (!text.trim() || running()) return;
    setRunning(true);
    setError("");
    try {
      const { hash } = await props.createCommit({ message: text, all: all() });
      setMessage("");
      props.onCommitted(shortHash(hash), text.trim().split("\n")[0] ?? "");
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setRunning(false);
    }
  };
  return (
    <div class="flex flex-col gap-1.5 px-2 pb-2">
      <Field>
        <FieldLabel class="sr-only">Commit message</FieldLabel>
        <Textarea
          value={message()}
          onValueChange={(value) => {
            setMessage(value);
            setError("");
          }}
          placeholder="Commit message"
          autoResize
          rows={2}
          class="max-h-40 min-h-14"
          onKeyDown={(event: KeyboardEvent) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void commit();
            }
          }}
        />
      </Field>
      <div class="flex items-center gap-2">
        <span class="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {all()
            ? `Nothing staged · commits all ${total()}`
            : `${props.staged} of ${total()} files staged`}
        </span>
        <Button
          variant="primary"
          size="sm"
          iconSide="end"
          aria-keyshortcuts="Meta+Enter"
          disabled={!message().trim() || running()}
          onClick={() => commit()}
        >
          {all() ? "Commit all" : "Commit"}
          <Kbd
            decorative
            class="bg-primary-foreground/15 text-primary-foreground"
          >
            ⌘↵
          </Kbd>
        </Button>
      </div>
      <Show when={error()}>
        <p role="alert" class="text-xs text-destructive">
          {error()}
        </p>
      </Show>
    </div>
  );
}
