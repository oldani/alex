import { useEffect, useRef, useState } from "react";
import type { LoginEvent, LoginPrompt, LoginState } from "@alex/protocol";
import { api, errorMessage } from "@/lib/api";
import { socketClient } from "@/lib/socket";
import { loginValidator } from "@/features/providers/schemas";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
  FieldSet,
  FieldLegend,
} from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";

function LoginEventView({ event }: { event: LoginEvent }) {
  const expiresInSeconds =
    event.type === "device_code" ? event.expiresInSeconds : undefined;
  const [remaining, setRemaining] = useState(expiresInSeconds);
  const [copied, setCopied] = useState("");
  useEffect(() => {
    if (expiresInSeconds === undefined) return;
    const until = Date.now() + expiresInSeconds * 1000;
    const timer = setInterval(
      () => setRemaining(Math.max(0, Math.ceil((until - Date.now()) / 1000))),
      1000,
    );
    return () => clearInterval(timer);
  }, [expiresInSeconds]);
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied("Copied");
    } catch {
      setCopied("Select the text to copy it.");
    }
  }
  if (event.type === "auth_url")
    return (
      <div className="flex flex-col gap-3">
        <Button
          variant="outline"
          onClick={() => window.open(event.url, "_blank", "noopener")}
        >
          Open sign-in page
        </Button>
        <Input
          aria-label="Sign-in page address"
          readOnly
          value={event.url}
          onFocus={(e) => e.currentTarget.select()}
        />
        <Button variant="ghost" onClick={() => void copy(event.url)}>
          Copy address
        </Button>
        {event.instructions && (
          <p className="text-sm text-muted-foreground">{event.instructions}</p>
        )}
        <p role="status" className="text-sm">
          {copied}
        </p>
      </div>
    );
  if (event.type === "device_code")
    return (
      <div className="flex flex-col gap-3">
        <p className="select-text font-mono text-2xl">{event.userCode}</p>
        <Button variant="outline" onClick={() => void copy(event.userCode)}>
          Copy code
        </Button>
        <a
          href={event.verificationUri}
          target="_blank"
          rel="noopener noreferrer"
          className="underline"
        >
          Open verification page
        </a>
        {remaining !== undefined && (
          <p className="text-sm text-muted-foreground">
            {remaining
              ? `Expires in ${remaining}s`
              : "Code expired. Try signing in again."}
          </p>
        )}
        <p role="status" className="text-sm">
          {copied}
        </p>
      </div>
    );
  return (
    <div className="flex flex-col gap-2 text-sm text-muted-foreground">
      <p role="status">{event.message}</p>
      {event.type === "info" &&
        event.links?.map((link) => (
          <a
            key={link.url}
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            className="underline"
          >
            {link.label ?? "Open information page"}
          </a>
        ))}
    </div>
  );
}
function PromptForm({
  prompt,
  loginId,
}: {
  prompt: LoginPrompt;
  loginId: string;
}) {
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function submit() {
    setPending(true);
    setError("");
    try {
      await api("POST", `/api/logins/${loginId}/answer`, {
        promptId: prompt.id,
        value,
      });
      setValue("");
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <FieldGroup>
        <Field data-invalid={!!error}>
          {prompt.type === "select" ? (
            <FieldSet>
              <FieldLegend>{prompt.message}</FieldLegend>
              {prompt.options.map((option) => (
                <Field key={option.id} orientation="horizontal">
                  <input
                    type="radio"
                    id={option.id}
                    name={prompt.id}
                    value={option.id}
                    checked={value === option.id}
                    onChange={() => setValue(option.id)}
                  />
                  <FieldLabel htmlFor={option.id}>
                    {option.label}
                    {option.description && <span>{option.description}</span>}
                  </FieldLabel>
                </Field>
              ))}
            </FieldSet>
          ) : (
            <>
              <FieldLabel htmlFor={prompt.id}>{prompt.message}</FieldLabel>
              <Input
                id={prompt.id}
                type={prompt.type === "secret" ? "password" : "text"}
                autoComplete="off"
                spellCheck={false}
                value={value}
                placeholder={prompt.placeholder}
                onChange={(e) => setValue(e.target.value)}
                aria-invalid={!!error}
                aria-describedby={error ? "login-answer-error" : undefined}
              />
            </>
          )}
          {error && (
            <FieldDescription id="login-answer-error" role="alert">
              {error}
            </FieldDescription>
          )}
        </Field>
        <Button disabled={pending || !value.trim()} type="submit">
          {pending && <Spinner />}Submit
        </Button>
      </FieldGroup>
    </form>
  );
}
export function ProviderLogin({
  loginId,
  providerName,
  onClose,
  onRetry,
}: {
  loginId: string;
  providerName: string;
  onClose: () => void;
  onRetry: () => void;
}) {
  const [state, setState] = useState<LoginState>();
  const [error, setError] = useState("");
  useEffect(
    () =>
      socketClient.subscribe(
        { kind: "login", loginId },
        {
          message: (update) => {
            if (update.t === "value") {
              if (!loginValidator.check(update.value))
                throw new Error("Invalid login state");
              setState(update.value);
            } else if (update.t === "error") setError(update.error.message);
          },
        },
      ),
    [loginId],
  );
  const status = state?.status;
  useEffect(() => {
    if (status === "done" || status === "cancelled") onClose();
  }, [status, onClose]);
  // Cancel only on an explicit close, so StrictMode's remount and finished logins don't send it.
  const running = useRef(true);
  running.current = !state || state.status === "running";
  function close() {
    if (running.current)
      void api("DELETE", `/api/logins/${loginId}`).catch(() => {});
    onClose();
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogTitle>Connect {providerName}</DialogTitle>
        <DialogDescription>
          On your phone? Paste the code or the page address after signing in.
        </DialogDescription>
        {error && <p role="alert">{error}</p>}
        {!state && !error && (
          <p role="status">
            <Spinner />
            Starting sign-in…
          </p>
        )}
        {state?.status === "running" && (
          <>
            {state.events.map((event, index) => (
              // Events are append-only and deduplicated by the backend.
              // biome-ignore lint/suspicious/noArrayIndexKey: stable append-only list.
              <LoginEventView key={index} event={event} />
            ))}
            {state.prompt ? (
              <PromptForm
                key={state.prompt.id}
                loginId={loginId}
                prompt={state.prompt}
              />
            ) : (
              <p role="status">Waiting for sign-in…</p>
            )}
          </>
        )}
        {state?.status === "failed" && (
          <>
            <p role="alert">{state.message}</p>
            <Button onClick={onRetry}>Try again</Button>
          </>
        )}
        <Button variant="ghost" onClick={close}>
          Cancel
        </Button>
      </DialogContent>
    </Dialog>
  );
}
