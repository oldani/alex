import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, CircleCheck, Copy, ExternalLink } from "lucide-react";
import { cn } from "cn";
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
import { ProviderMark, SettingsGroup } from "@/components/settings-list";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

function useCopy() {
  const [copied, setCopied] = useState("");
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(""), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  return {
    copied,
    copy: (what: string, value: string) =>
      navigator.clipboard.writeText(value).then(
        () => setCopied(what),
        () => setCopied("failed"),
      ),
  };
}

function useSecondsLeft(seconds: number | undefined) {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    if (seconds === undefined) return;
    const until = Date.now() + seconds * 1000;
    const timer = setInterval(
      () => setLeft(Math.max(0, Math.ceil((until - Date.now()) / 1000))),
      1000,
    );
    return () => clearInterval(timer);
  }, [seconds]);
  return left;
}

function Step({
  n,
  done,
  title,
  children,
}: {
  n: number;
  done?: boolean;
  title: string;
  children: ReactNode;
}) {
  return (
    <li className="flex gap-3 px-4 py-3.5">
      <span
        aria-hidden="true"
        className={cn(
          "flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition-colors duration-150 ease-out",
          done ? "bg-primary text-primary-foreground" : "bg-muted",
        )}
      >
        {done ? <Check className="size-3.5" /> : n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        <p className="pt-0.5 text-[15px] font-medium">{title}</p>
        {children}
      </div>
    </li>
  );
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
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {prompt.type === "select" ? (
        <fieldset className="flex flex-col gap-1">
          <legend className="sr-only">{prompt.message}</legend>
          {prompt.options.map((option) => (
            <label
              key={option.id}
              className="flex min-h-10 cursor-pointer items-start gap-2.5 py-1.5 text-sm"
            >
              <input
                type="radio"
                name={prompt.id}
                value={option.id}
                checked={value === option.id}
                onChange={() => setValue(option.id)}
                className="mt-0.5 size-4 accent-primary"
              />
              <span className="flex flex-col">
                {option.label}
                {option.description && (
                  <span className="text-xs text-muted-foreground">
                    {option.description}
                  </span>
                )}
              </span>
            </label>
          ))}
        </fieldset>
      ) : (
        <Input
          aria-label={prompt.message}
          type={prompt.type === "secret" ? "password" : "text"}
          autoComplete="off"
          spellCheck={false}
          placeholder={prompt.placeholder}
          value={value}
          aria-invalid={!!error}
          onChange={(e) => setValue(e.target.value)}
          className="h-10 rounded-xl"
        />
      )}
      {error && (
        <p role="alert" className="text-xs leading-relaxed text-destructive">
          {error}
        </p>
      )}
      <Button
        type="submit"
        className="self-start"
        disabled={pending || !value.trim()}
      >
        {pending && <Spinner />}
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
  const left = useSecondsLeft(event.expiresInSeconds);
  return (
    <div className="flex flex-col items-center gap-4 px-4 py-6 text-center">
      <p className="text-sm text-muted-foreground">Enter this code</p>
      <p className="select-text font-mono text-3xl font-semibold tracking-[0.15em]">
        {event.userCode}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button
          variant="outline"
          onClick={() => void copy("code", event.userCode)}
        >
          <Copy data-icon="inline-start" />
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
      </div>
      {left !== undefined && (
        <p className="text-xs tabular-nums text-muted-foreground">
          {left
            ? `Code expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`
            : "Code expired. Go back and sign in again."}
        </p>
      )}
    </div>
  );
}

/**
 * A provider's sign-in as a page in the settings stack: open the provider's page, sign in, and
 * paste the code back when the localhost callback can't be reached (as on a phone). Leaving the
 * page while the sign-in runs cancels it.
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
  const [opened, setOpened] = useState(false);
  const [restartError, setRestartError] = useState("");
  const { copied, copy } = useCopy();
  const provider = providers?.find((p) => p.id === providerId);

  // Cancel only when the page really goes away; StrictMode's remount and finished logins don't.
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
  // A cancelled sign-in (from another tab, say) has nothing left to show.
  useEffect(() => {
    if (state?.status === "cancelled") nav.pop();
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

  const label =
    provider?.methods.find((m) => m.type === "oauth")?.loginLabel ??
    `Sign in to ${provider?.name ?? "the provider"}`;
  const header = (
    <div className="flex items-center gap-3 px-1">
      <ProviderMark
        name={provider?.name ?? providerId}
        className="size-10 rounded-xl bg-background dark:bg-card"
      />
      <div className="flex min-w-0 flex-col">
        <p className="text-[15px] font-medium">{label}</p>
        <p className="text-xs text-muted-foreground">
          Uses your {provider?.name ?? ""} subscription instead of an API key.
        </p>
      </div>
    </div>
  );

  if (state?.status === "done")
    return (
      <div className="flex flex-col items-center gap-3 px-4 pt-8 text-center">
        <CircleCheck className="size-12 text-primary dark:text-chart-2" />
        <h3 className="text-lg font-semibold">
          Connected to {provider?.name ?? "the provider"}
        </h3>
        <p className="max-w-xs text-sm text-muted-foreground">
          Its models are in the pickers now. Choose which ones to show on the
          provider page.
        </p>
        <Button size="lg" className="mt-2 min-w-32" onClick={nav.pop}>
          Done
        </Button>
      </div>
    );

  if (state?.status === "failed" || error)
    return (
      <>
        {header}
        <div
          role="alert"
          className="flex flex-col items-start gap-3 rounded-2xl bg-destructive/10 p-4 text-sm text-destructive"
        >
          <p>{state?.status === "failed" ? state.message : error}</p>
          <Button variant="outline" onClick={() => void restart()}>
            Try again
          </Button>
          {restartError && <p>{restartError}</p>}
        </div>
      </>
    );

  if (state?.status !== "running")
    return (
      <>
        {header}
        <p
          role="status"
          className="flex items-center gap-2 px-1 text-sm text-muted-foreground"
        >
          <Spinner /> Starting sign-in…
        </p>
      </>
    );

  const auth = state.events.find((e) => e.type === "auth_url");
  const device = state.events.find((e) => e.type === "device_code");
  const notes = state.events.filter(
    (e) => e.type === "info" || e.type === "progress",
  );
  const latest = notes.at(-1);
  const status = (
    <p
      role="status"
      className="flex items-center gap-2 text-sm text-muted-foreground"
    >
      <Spinner />
      {latest?.message ?? "Waiting for sign-in…"}
    </p>
  );
  return (
    <>
      {header}
      {auth ? (
        <SettingsGroup>
          <ol className="[&>*+*]:border-t [&>*+*]:border-border/70">
            <Step
              n={1}
              done={opened}
              title={`Sign in to ${provider?.name ?? "the provider"}`}
            >
              {auth.instructions && (
                <p className="text-xs leading-relaxed text-muted-foreground">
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
                  <ExternalLink data-icon="inline-end" />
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
              title={state.prompt ? state.prompt.message : "Finish signing in"}
            >
              {state.prompt ? (
                <PromptForm
                  key={state.prompt.id}
                  prompt={state.prompt}
                  loginId={loginId}
                />
              ) : (
                status
              )}
            </Step>
          </ol>
        </SettingsGroup>
      ) : device ? (
        <SettingsGroup footer="Alex finishes on its own once you approve. Keep this page open.">
          <DeviceCode event={device} />
          <div className="px-4 py-3">{status}</div>
        </SettingsGroup>
      ) : state.prompt ? (
        <SettingsGroup header={state.prompt.message}>
          <div className="p-3">
            <PromptForm
              key={state.prompt.id}
              prompt={state.prompt}
              loginId={loginId}
            />
          </div>
        </SettingsGroup>
      ) : (
        <div className="px-1">{status}</div>
      )}
      {notes
        .filter((e) => e.type === "info" && e.links?.length)
        .flatMap((e) => (e.type === "info" ? (e.links ?? []) : []))
        .map((link) => (
          <a
            key={link.url}
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            className="px-1 text-sm text-primary underline underline-offset-4 dark:text-chart-2"
          >
            {link.label ?? "Open information page"}
          </a>
        ))}
      {copied === "failed" && (
        <p className="px-1 text-xs text-muted-foreground">
          Copying failed. Select the text to copy it.
        </p>
      )}
    </>
  );
}
