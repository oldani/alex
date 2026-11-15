import { useState } from "react";
import { Providers, type ProviderStatus } from "@plugins/providers/contract";
import { errorMessage } from "@/lib/api";
import { useContract } from "@/lib/chord";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { useProviders } from "@/features/providers/use-providers";
import { useSettingsNav } from "@/features/settings/navigation";
import {
  ProviderMark,
  SettingsConfirm,
  SettingsGroup,
  SettingsRow,
  SettingsSwitch,
  SettingsSwitchRow,
} from "@/components/settings-list";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

const contextLabel = (tokens: number) =>
  tokens >= 1_000_000
    ? `${Math.round(tokens / 100_000) / 10}M context`
    : `${Math.round(tokens / 1000)}K context`;
const markStatus = (provider: ProviderStatus) =>
  provider.error ? "error" : provider.stored ? "connected" : undefined;
const signIn = (provider: ProviderStatus) =>
  provider.methods.find((m) => m.type === "oauth");
const takesKey = (provider: ProviderStatus) =>
  provider.methods.some((m) => m.type === "api_key");

function useModelCount(provider: ProviderStatus) {
  const { models } = useProviders();
  const own = models?.filter((m) => m.provider === provider.id) ?? [];
  const on = own.filter((m) => m.enabled).length;
  if (!own.length) return undefined;
  return on === own.length ? "All models" : `${on} of ${own.length}`;
}

function ConnectedRow({ provider }: { provider: ProviderStatus }) {
  const nav = useSettingsNav();
  const count = useModelCount(provider);
  return (
    <SettingsRow
      icon={<ProviderMark name={provider.name} status={markStatus(provider)} />}
      label={provider.name}
      detail={
        provider.error
          ? "Needs reconnecting"
          : provider.stored === "oauth"
            ? "Signed in with subscription"
            : "API key"
      }
      value={provider.error ? undefined : count}
      onClick={() =>
        nav.push({ kind: "provider", id: provider.id }, provider.name)
      }
    />
  );
}

export function ProviderSettings() {
  const nav = useSettingsNav();
  const { providers, providersError, reload } = useProviders();
  const connected = providers?.filter((p) => p.stored) ?? [];
  const available = providers?.filter((p) => !p.stored) ?? [];
  return (
    <>
      {providersError && (
        <div role="alert" className="flex flex-col items-start gap-3 px-1">
          <p className="text-sm">{providersError}</p>
          <Button variant="outline" onClick={reload}>
            Try again
          </Button>
        </div>
      )}
      {!providers && !providersError && (
        <p
          role="status"
          className="flex items-center gap-2 px-1 text-sm text-muted-foreground"
        >
          <Spinner />
          Loading providers…
        </p>
      )}
      {connected.length > 0 && (
        <SettingsGroup
          header="Connected"
          footer="Credentials stay on your computer."
        >
          {connected.map((provider) => (
            <ConnectedRow key={provider.id} provider={provider} />
          ))}
        </SettingsGroup>
      )}
      {available.length > 0 && (
        <SettingsGroup
          header="Available"
          footer={
            connected.length
              ? undefined
              : "Add an API key or sign in to connect a provider. Credentials stay on your computer."
          }
        >
          {available.map((provider) => (
            <SettingsRow
              key={provider.id}
              icon={<ProviderMark name={provider.name} />}
              label={provider.name}
              detail={[
                signIn(provider) && "Sign in",
                takesKey(provider) && "API key",
              ]
                .filter(Boolean)
                .join(" or ")}
              value="Connect"
              onClick={() =>
                nav.push({ kind: "provider", id: provider.id }, provider.name)
              }
            />
          ))}
        </SettingsGroup>
      )}
    </>
  );
}

/** Search appears once a provider has more models than fit at a glance. */
const SEARCH_AFTER = 10;

/** Which of a provider's models the pickers list; every model until the owner narrows it. */
function ProviderModels({ provider }: { provider: ProviderStatus }) {
  const { models, setEnabledModels, enabledError } = useProviders();
  const [query, setQuery] = useState("");
  const own = models?.filter((m) => m.provider === provider.id) ?? [];
  if (!own.length) return null;
  const enabled = own.filter((m) => m.enabled).map((m) => m.id);
  const words = query.trim().toLowerCase().split(/\s+/);
  const shown = own.filter((m) =>
    words.every((w) => `${m.name} ${m.id}`.toLowerCase().includes(w)),
  );
  const set = (modelIds: string[] | null) =>
    setEnabledModels({ provider: provider.id, modelIds });
  const toggle = (id: string, on: boolean) => {
    const next = on ? [...enabled, id] : enabled.filter((e) => e !== id);
    set(next.length === own.length ? null : next);
  };
  const error =
    enabledError?.provider === provider.id ? enabledError.message : "";
  return (
    <SettingsGroup
      header="Models"
      footer={
        error ? (
          <span role="alert" className="text-destructive">
            {error}
          </span>
        ) : (
          "The model picker lists only enabled models."
        )
      }
    >
      {own.length > SEARCH_AFTER && (
        <div className="p-2">
          <Input
            type="search"
            placeholder="Search models"
            aria-label={`Search ${provider.name} models`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-9 rounded-xl"
          />
        </div>
      )}
      <SettingsSwitchRow
        label="All models"
        checked={enabled.length === own.length}
        onChange={(on) => set(on ? null : [])}
      />
      {shown.length ? (
        shown.map((m) => (
          <SettingsRow
            key={m.id}
            label={m.name}
            detail={contextLabel(m.contextWindow)}
            trailing={
              <SettingsSwitch
                label={m.name}
                checked={m.enabled}
                onChange={(on) => toggle(m.id, on)}
              />
            }
          />
        ))
      ) : (
        <p className="px-4 py-3 text-sm text-muted-foreground">
          No models match “{query.trim()}”.
        </p>
      )}
    </SettingsGroup>
  );
}

function ApiKeyForm({
  provider,
  pending,
  error,
  save,
}: {
  provider: ProviderStatus;
  pending: boolean;
  error: string;
  save: (key: string) => Promise<boolean>;
}) {
  const [key, setKey] = useState("");
  const [confirming, setConfirming] = useState(false);
  async function submit() {
    setConfirming(false);
    if (await save(key)) setKey("");
  }
  return (
    <form
      className="flex flex-col gap-2 p-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (provider.stored === "oauth") setConfirming(true);
        else void submit();
      }}
    >
      <div className="flex gap-2">
        <Input
          type="password"
          aria-label={`${provider.name} API key`}
          placeholder="Paste a key"
          autoComplete="off"
          spellCheck={false}
          value={key}
          aria-invalid={!!error}
          onChange={(e) => setKey(e.target.value)}
          className="h-9 min-w-0 flex-1 rounded-xl"
        />
        <Button type="submit" size="lg" disabled={pending || !key.trim()}>
          {pending && <Spinner />}
          Save
        </Button>
      </div>
      <SettingsConfirm
        open={confirming}
        title={`Replace ${provider.name} sign-in?`}
        description="Saving this API key replaces your subscription sign-in. You can sign in again later."
        action="Replace sign-in"
        pending={pending}
        onConfirm={() => void submit()}
        onCancel={() => setConfirming(false)}
      />
    </form>
  );
}

/** One provider: how it connects, which of its models the pickers list, and disconnecting. */
export function ProviderPage({ id }: { id: string }) {
  const nav = useSettingsNav();
  const { providers } = useProviders();
  const { ref } = useContract(Providers, {});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const provider = providers?.find((p) => p.id === id);
  if (!provider) return null;
  async function run(action: (r: NonNullable<typeof ref>) => Promise<unknown>) {
    setPending(true);
    setError("");
    try {
      if (!ref) throw new Error("Providers are still loading");
      await action(ref);
      return true;
    } catch (reason) {
      setError(errorMessage(reason));
      return false;
    } finally {
      setPending(false);
    }
  }
  const oauth = signIn(provider);
  const stored = provider.stored;
  return (
    <>
      <div className="flex flex-col items-center gap-2 pt-1 text-center">
        <ProviderMark
          name={provider.name}
          status={markStatus(provider)}
          className="size-14 rounded-2xl bg-background text-lg dark:bg-card"
        />
        <p className="text-sm text-muted-foreground">
          {stored === "oauth"
            ? "Signed in with your subscription"
            : stored === "api_key"
              ? "Connected with an API key"
              : "Not connected"}
        </p>
      </div>
      {provider.error && (
        <p
          role="alert"
          className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {provider.error.message}
        </p>
      )}
      {error && (
        <p role="alert" className="px-1 text-sm text-destructive">
          {error}
        </p>
      )}
      {oauth && (stored !== "oauth" || provider.error) && (
        <SettingsGroup
          footer={
            stored === "api_key"
              ? "Signing in replaces the saved API key."
              : "Opens the provider’s sign-in page. On your phone, paste the code or page address back here."
          }
        >
          <SettingsRow
            label={oauth.loginLabel ?? "Sign in"}
            tone="primary"
            disabled={pending}
            trailing={pending ? <Spinner className="mr-2" /> : undefined}
            onClick={() =>
              void run(async (r) => {
                const { id: loginId } = await r.startLogin(
                  { provider: provider.id },
                  BACKGROUND_CONTEXT,
                );
                nav.push(
                  { kind: "sign-in", provider: provider.id, loginId },
                  "Sign in",
                );
              })
            }
          />
        </SettingsGroup>
      )}
      {takesKey(provider) && (
        <SettingsGroup
          header={stored === "api_key" ? "Replace API key" : "API key"}
          footer={
            stored === "oauth"
              ? "Saving a key replaces your subscription sign-in."
              : undefined
          }
        >
          <ApiKeyForm
            provider={provider}
            pending={pending}
            error={error}
            save={(key) =>
              run((r) =>
                r.setApiKey({ provider: provider.id, key }, BACKGROUND_CONTEXT),
              )
            }
          />
        </SettingsGroup>
      )}
      {stored && !provider.error && <ProviderModels provider={provider} />}
      {stored && (
        <SettingsGroup>
          <SettingsRow
            label={stored === "oauth" ? "Log out" : "Remove key"}
            tone="destructive"
            disabled={pending}
            onClick={() => setConfirming(true)}
          />
        </SettingsGroup>
      )}
      <SettingsConfirm
        open={confirming}
        title={`Disconnect ${provider.name}?`}
        description="This removes the saved credential. Its models leave the pickers until you connect again."
        action={stored === "oauth" ? "Log out" : "Remove key"}
        pending={pending}
        onCancel={() => setConfirming(false)}
        onConfirm={() =>
          void run((r) =>
            r.logout({ provider: provider.id }, BACKGROUND_CONTEXT),
          ).then((ok) => {
            setConfirming(false);
            if (ok) nav.pop();
          })
        }
      />
    </>
  );
}
