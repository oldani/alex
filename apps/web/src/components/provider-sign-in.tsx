import { useEffect, useRef, useState } from "react";
import { CircleCheck, ExternalLink } from "lucide-react";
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
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@/components/ui/item";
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
    <Card>
      <CardHeader>
        <CardTitle>Enter this code</CardTitle>
        <CardDescription>
          {left === undefined
            ? "Approve the sign-in on the verification page."
            : left
              ? `Expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`
              : "Code expired. Go back and sign in again."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <p className="font-mono text-3xl font-semibold tracking-widest select-text">
          {event.userCode}
        </p>
      </CardContent>
      <CardFooter className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          onClick={() => void copy("code", event.userCode)}
        >
          {copied === "code" ? "Copied" : "Copy code"}
        </Button>
        <Button
          onClick={() =>
            window.open(event.verificationUri, "_blank", "noopener")
          }
        >
          Open verification page
          <ExternalLink data-icon="inline-end" />
        </Button>
      </CardFooter>
    </Card>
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
      nav.replace({ kind: "sign-in", provider: providerId, loginId: id });
    } catch (reason) {
      setRestartError(errorMessage(reason));
    }
  }

  const name = provider?.name ?? "the provider";
  if (state?.status === "done")
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <CircleCheck />
          </EmptyMedia>
          <EmptyTitle>Connected to {name}</EmptyTitle>
          <EmptyDescription>
            Its models are in the pickers now. Choose which ones to show on the
            provider page.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button onClick={nav.back}>Done</Button>
        </EmptyContent>
      </Empty>
    );

  const header = provider && (
    <div className="flex items-center gap-3">
      <ProviderAvatar provider={provider} size="lg" />
      <p className="text-sm text-muted-foreground">
        {provider.methods.find((m) => m.type === "oauth")?.loginLabel ??
          `Sign in to ${name}`}
        . Uses your subscription instead of an API key.
      </p>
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
  return (
    <>
      {header}
      {auth && (
        <Item variant="outline">
          <ItemContent>
            <ItemTitle>Sign in to {name}</ItemTitle>
            {auth.instructions && (
              <ItemDescription>{auth.instructions}</ItemDescription>
            )}
          </ItemContent>
          <ItemActions className="flex-wrap">
            <Button
              variant="ghost"
              onClick={() => void copy("address", auth.url)}
            >
              {copied === "address" ? "Copied" : "Copy address"}
            </Button>
            <Button onClick={() => window.open(auth.url, "_blank", "noopener")}>
              Open sign-in page
              <ExternalLink data-icon="inline-end" />
            </Button>
          </ItemActions>
        </Item>
      )}
      {device && <DeviceCode event={device} />}
      {state.prompt ? (
        <PromptForm
          key={state.prompt.id}
          prompt={state.prompt}
          loginId={loginId}
        />
      ) : (
        <p role="status" className="flex items-center gap-2 text-sm">
          <Spinner />
          {notes.at(-1)?.message ?? "Waiting for sign-in…"}
        </p>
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
