import { useEffect, useRef, useState } from "react";
import { Check, CircleCheck, Copy, ExternalLink } from "lucide-react";
import {
  Login,
  Providers,
  type LoginEvent,
  type LoginPrompt,
} from "@plugins/providers/contract";
import { errorMessage } from "@/lib/api";
import { useContract } from "@/lib/chord";
import { useWatch } from "@earendil-works/chord/react";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { useProviders } from "@/features/providers/use-providers";
import { useSettingsNav } from "@/features/settings/navigation";
import { ProviderAvatar } from "@/components/provider-settings";
import { SettingsGroup } from "@/components/settings-section";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Spinner } from "@/components/ui/spinner";

function useCopy() {
  const [copied, setCopied] = useState("");
  async function copy(what: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(what);
    } catch {
      setCopied("");
    }
  }
  return { copied, copy };
}

function PromptForm({
  prompt,
  loginId,
}: {
  prompt: LoginPrompt;
  loginId: string;
}) {
  const { ref } = useContract(Login, { id: loginId });
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function submit() {
    setPending(true);
    setError("");
    try {
      if (!ref) throw new Error("Sign-in is still loading");
      await ref.answer({ step: prompt.id, value }, BACKGROUND_CONTEXT);
      setValue("");
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setPending(false);
    }
  }
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {prompt.type === "select" ? (
        <FieldSet data-invalid={!!error || undefined}>
          <FieldLegend variant="label">{prompt.message}</FieldLegend>
          <RadioGroup value={value} onValueChange={(v) => setValue(String(v))}>
            {prompt.options.map((option) => (
              <Field key={option.id} orientation="horizontal">
                <RadioGroupItem value={option.id} id={option.id} />
                <FieldLabel
                  htmlFor={option.id}
                  className="flex-col items-start gap-0.5"
                >
                  {option.label}
                  {option.description && (
                    <FieldDescription>{option.description}</FieldDescription>
                  )}
                </FieldLabel>
              </Field>
            ))}
          </RadioGroup>
          {error && <FieldError>{error}</FieldError>}
        </FieldSet>
      ) : (
        <Field data-invalid={!!error || undefined}>
          <FieldLabel htmlFor={prompt.id}>{prompt.message}</FieldLabel>
          <Input
            id={prompt.id}
            type={prompt.type === "secret" ? "password" : "text"}
            autoComplete="off"
            spellCheck={false}
            placeholder={prompt.placeholder}
            value={value}
            aria-invalid={!!error || undefined}
            onChange={(e) => setValue(e.target.value)}
          />
          {error && <FieldError>{error}</FieldError>}
        </Field>
      )}
      <Button
        type="submit"
        className="self-start"
        disabled={pending || !value.trim()}
      >
        {pending && <Spinner data-icon="inline-start" />}
        Continue
      </Button>
    </form>
  );
}

function DeviceCode({
  event,
}: {
  event: Extract<LoginEvent, { type: "device_code" }>;
}) {
  const { copied, copy } = useCopy();
  const [left, setLeft] = useState(event.expiresInSeconds);
  useEffect(() => {
    if (event.expiresInSeconds === undefined) return;
    const until = Date.now() + event.expiresInSeconds * 1000;
    const timer = setInterval(
      () => setLeft(Math.max(0, Math.ceil((until - Date.now()) / 1000))),
      1000,
    );
    return () => clearInterval(timer);
  }, [event.expiresInSeconds]);
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-6 text-center">
      <p className="text-sm text-muted-foreground">Enter this code</p>
      <p className="font-mono text-3xl font-semibold tracking-widest select-text">
        {event.userCode}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button
          variant="outline"
          onClick={() => void copy("code", event.userCode)}
        >
          <Copy className="size-4.5" data-icon="inline-start" />
          {copied === "code" ? "Copied" : "Copy code"}
        </Button>
        <Button
          onClick={() =>
            window.open(event.verificationUri, "_blank", "noopener")
          }
        >
          Open verification page
          <ExternalLink className="size-4.5" data-icon="inline-end" />
        </Button>
      </div>
      {left !== undefined && (
        <p className="text-xs text-muted-foreground tabular-nums">
          {left
            ? `Code expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`
            : "Code expired. Go back and sign in again."}
        </p>
      )}
    </div>
  );
}

/** A numbered step: the badge turns into a check once it is done. */
function Step({
  n,
  done,
  title,
  children,
}: {
  n: number;
  done?: boolean;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <li className="flex gap-3 px-4 py-3.5">
      <Badge
        variant={done ? "default" : "secondary"}
        className="size-6 rounded-full p-0"
      >
        {done ? <Check className="size-4.5" /> : n}
      </Badge>
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        <p className="text-[15px] font-medium">{title}</p>
        {children}
      </div>
    </li>
  );
}

/**
 * A provider's sign-in as a settings page: open the provider's page, sign in, and paste the
 * code back when the localhost callback can't be reached (as on a phone). Leaving the page
 * while the sign-in runs cancels it.
 */
export function ProviderSignIn({
  providerId,
  loginId,
}: {
  providerId: string;
  loginId: string;
}) {
  const nav = useSettingsNav();
  const { providers } = useProviders();
  const providersContract = useContract(Providers, {});
  const { ref, error } = useContract(Login, { id: loginId });
  const state = useWatch(ref?.value);
  const [restartError, setRestartError] = useState("");
  const [opened, setOpened] = useState(false);
  const { copied, copy } = useCopy();
  const provider = providers?.find((p) => p.id === providerId);

  // Cancel only when the page goes away for real: StrictMode's remount and finished sign-ins don't.
  const running = useRef(true);
  running.current = !state || state.status === "running";
  const cancel = useRef(() => {});
  cancel.current = () => {
    if (running.current) void ref?.cancel(BACKGROUND_CONTEXT).catch(() => {});
  };
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      queueMicrotask(() => {
        if (!mounted.current) cancel.current();
      });
    };
  }, []);
  useEffect(() => {
    if (state?.status === "cancelled") nav.back();
  }, [state?.status, nav]);

  async function restart() {
    setRestartError("");
    try {
      const contract = providersContract.ref;
      if (!contract) throw new Error("Providers are still loading");
      const { id } = await contract.startLogin(
        { provider: providerId },
        BACKGROUND_CONTEXT,
      );
      setOpened(false);
      nav.replace({ kind: "sign-in", provider: providerId, loginId: id });
    } catch (reason) {
      setRestartError(errorMessage(reason));
    }
  }

  const name = provider?.name ?? "the provider";
  if (state?.status === "done")
    return (
      <Empty className="p-6">
        <EmptyHeader>
          <EmptyMedia>
            <CircleCheck className="size-12 text-primary dark:text-chart-2" />
          </EmptyMedia>
          <EmptyTitle>Connected to {name}</EmptyTitle>
          <EmptyDescription>
            Its models are in the pickers now. Choose which ones to show on the
            provider page.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button size="lg" className="min-w-32" onClick={nav.back}>
            Done
          </Button>
        </EmptyContent>
      </Empty>
    );

  const header = provider && (
    <div className="flex items-center gap-3 px-1">
      <ProviderAvatar
        provider={provider}
        className="size-10 rounded-xl *:data-[slot=avatar-fallback]:bg-background dark:*:data-[slot=avatar-fallback]:bg-card"
      />
      <div className="flex min-w-0 flex-col">
        <p className="text-[15px] font-medium">
          {provider.methods.find((m) => m.type === "oauth")?.loginLabel ??
            `Sign in to ${name}`}
        </p>
        <p className="text-xs text-muted-foreground">
          Uses your {name} subscription instead of an API key.
        </p>
      </div>
    </div>
  );

  if (state?.status === "failed" || error)
    return (
      <>
        {header}
        <Alert variant="destructive">
          <AlertDescription className="flex flex-col items-start gap-3">
            {state?.status === "failed" ? state.message : error}
            <Button variant="outline" onClick={() => void restart()}>
              Try again
            </Button>
            {restartError}
          </AlertDescription>
        </Alert>
      </>
    );

  if (state?.status !== "running")
    return (
      <>
        {header}
        <p role="status" className="flex items-center gap-2 text-sm">
          <Spinner /> Starting sign-in…
        </p>
      </>
    );

  const auth = state.events.find((e) => e.type === "auth_url");
  const device = state.events.find((e) => e.type === "device_code");
  const notes = state.events.filter(
    (e) => e.type === "info" || e.type === "progress",
  );
  const links = notes.flatMap((e) =>
    e.type === "info" ? (e.links ?? []) : [],
  );
  const status = (
    <p
      role="status"
      className="flex items-center gap-2 text-sm text-muted-foreground"
    >
      <Spinner />
      {notes.at(-1)?.message ?? "Waiting for sign-in…"}
    </p>
  );
  const prompt = state.prompt && (
    <PromptForm key={state.prompt.id} prompt={state.prompt} loginId={loginId} />
  );
  return (
    <>
      {header}
      {auth ? (
        <SettingsGroup description="Signing in on this phone works too: the page opens in a new tab, and you come back here to paste.">
          <ol className="divide-y divide-border/70 border-0">
            <Step n={1} done={opened} title={`Sign in to ${name}`}>
              {auth.instructions && (
                <p className="text-xs text-muted-foreground">
                  {auth.instructions}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  variant={opened ? "outline" : "default"}
                  onClick={() => {
                    setOpened(true);
                    window.open(auth.url, "_blank", "noopener");
                  }}
                >
                  {opened ? "Open again" : "Open sign-in page"}
                  <ExternalLink className="size-4.5" data-icon="inline-end" />
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => void copy("address", auth.url)}
                >
                  {copied === "address" ? "Copied" : "Copy address"}
                </Button>
              </div>
            </Step>
            <Step
              n={2}
              title={state.prompt ? "Paste it here" : "Finish signing in"}
            >
              {prompt ?? status}
            </Step>
          </ol>
        </SettingsGroup>
      ) : device ? (
        <SettingsGroup description="Alex finishes on its own once you approve. Keep this page open.">
          <DeviceCode event={device} />
          <div className="px-4 py-3">{status}</div>
        </SettingsGroup>
      ) : prompt ? (
        <SettingsGroup>
          <div className="p-4">{prompt}</div>
        </SettingsGroup>
      ) : (
        <div className="px-1">{status}</div>
      )}
      {links.map((link) => (
        <a
          key={link.url}
          href={link.url}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({
            variant: "link",
            className: "self-start px-0",
          })}
        >
          {link.label ?? "Open information page"}
        </a>
      ))}
    </>
  );
}
