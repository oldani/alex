import { useState } from "react";
import { ChevronDown } from "lucide-react";
import {
  Providers,
  type ProviderStatus,
} from "../../../backend/plugins/providers/contract";
import { errorMessage } from "@/lib/api";
import { useContract } from "@/lib/chord";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { useProviders } from "@/features/providers/use-providers";
import { ProviderLogin } from "@/components/provider-login";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

/** What a row can do. Owned by `ProviderSettings`, so a row moving between sections keeps it. */
type Actions = {
  pending: boolean;
  error: string;
  saveKey(key: string): Promise<boolean>;
  signIn(): void;
  remove(): Promise<boolean>;
};
type RowProps = { provider: ProviderStatus; actions: Actions };

const hasApiKey = (provider: ProviderStatus) =>
  provider.methods.some((m) => m.type === "api_key");
const errorId = (provider: ProviderStatus) => `error-${provider.id}`;

function Confirm({
  open,
  title,
  description,
  action,
  pending,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  action: string;
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button disabled={pending} onClick={onConfirm}>
            {action}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ActionError({
  provider,
  error,
}: {
  provider: ProviderStatus;
  error: string;
}) {
  return error ? (
    <p id={errorId(provider)} role="alert" className="text-sm text-destructive">
      {error}
    </p>
  ) : null;
}

function SignInButton({ provider, actions, size }: RowProps & { size?: "sm" }) {
  const oauth = provider.methods.find((m) => m.type === "oauth");
  if (!oauth) return null;
  return (
    <Button
      variant="outline"
      size={size}
      disabled={actions.pending}
      onClick={actions.signIn}
    >
      {oauth.loginLabel ?? "Sign in"}
    </Button>
  );
}

function ApiKeyForm({ provider, actions }: RowProps) {
  const [key, setKey] = useState("");
  const [confirming, setConfirming] = useState(false);
  async function save() {
    setConfirming(false);
    if (await actions.saveKey(key)) setKey("");
  }
  const id = `key-${provider.id}`;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (provider.stored === "oauth") setConfirming(true);
        else void save();
      }}
    >
      <Field data-invalid={!!actions.error}>
        <FieldLabel htmlFor={id}>API key</FieldLabel>
        <div className="flex flex-wrap gap-2">
          <Input
            id={id}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            aria-invalid={!!actions.error}
            aria-describedby={actions.error ? errorId(provider) : undefined}
            className="min-w-0 flex-1"
          />
          <Button type="submit" disabled={actions.pending || !key.trim()}>
            {actions.pending && <Spinner />}Save key
          </Button>
        </div>
      </Field>
      <Confirm
        open={confirming}
        title={`Replace ${provider.name} sign-in?`}
        description="Saving this API key replaces your subscription sign-in. You can sign in again later."
        action="Replace sign-in"
        pending={actions.pending}
        onConfirm={() => void save()}
        onCancel={() => setConfirming(false)}
      />
    </form>
  );
}

function AvailableProvider({ provider, actions }: RowProps) {
  return (
    <Collapsible
      render={
        <section
          className="flex flex-col gap-2 py-2"
          aria-label={provider.name}
        />
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{provider.name}</h3>
        <div className="flex flex-wrap gap-2">
          {hasApiKey(provider) && (
            <CollapsibleTrigger
              render={
                <Button
                  variant="outline"
                  size="sm"
                  disabled={actions.pending}
                />
              }
            >
              Add API key
            </CollapsibleTrigger>
          )}
          <SignInButton provider={provider} actions={actions} size="sm" />
        </div>
      </div>
      <ActionError provider={provider} error={actions.error} />
      {hasApiKey(provider) && (
        <CollapsibleContent>
          <ApiKeyForm provider={provider} actions={actions} />
        </CollapsibleContent>
      )}
    </Collapsible>
  );
}

/** Search appears once a provider has more models than fit at a glance. */
const SEARCH_AFTER = 10;
const contextLabel = (tokens: number) =>
  tokens >= 1_000_000
    ? `${Math.round(tokens / 100_000) / 10}M context`
    : `${Math.round(tokens / 1000)}K context`;

/** Which of a provider's models the pickers list; every model until the owner narrows it. */
function ProviderModels({ provider }: { provider: ProviderStatus }) {
  const { models, setEnabledModels, enabledError } = useProviders();
  const [query, setQuery] = useState("");
  const own = models?.filter((m) => m.provider === provider.id) ?? [];
  if (!own.length) return null;
  const enabled = own.filter((m) => m.enabled).map((m) => m.id);
  const all = enabled.length === own.length;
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
    <Collapsible render={<div className="flex flex-col gap-3 border-t pt-3" />}>
      <CollapsibleTrigger
        render={
          <Button
            variant="ghost"
            className="group/models -mx-2 min-h-11 justify-between"
          />
        }
      >
        <span>Models</span>
        <span className="flex items-center gap-2 text-muted-foreground">
          {all ? "All models" : `${enabled.length} of ${own.length} models`}
          <ChevronDown
            data-icon="inline-end"
            className="transition-transform duration-150 ease-out group-data-panel-open/models:rotate-180"
          />
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          The model picker lists only enabled models.
        </p>
        {own.length > SEARCH_AFTER && (
          <Input
            type="search"
            placeholder="Search models"
            aria-label={`Search ${provider.name} models`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={all}
            onClick={() => set(null)}
          >
            Enable all
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={enabled.length === 0}
            onClick={() => set([])}
          >
            Disable all
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {shown.length ? (
          <ul aria-label={`${provider.name} models`} className="flex flex-col">
            {shown.map((m) => (
              <li key={m.id} className="flex min-h-11 items-center gap-3">
                <Checkbox
                  id={`model-${provider.id}-${m.id}`}
                  checked={m.enabled}
                  onCheckedChange={(on) => toggle(m.id, on)}
                />
                <label
                  htmlFor={`model-${provider.id}-${m.id}`}
                  className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 text-sm"
                >
                  <span className="min-w-0 flex-1 truncate">{m.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {contextLabel(m.contextWindow)}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            No models match “{query.trim()}”.
          </p>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

function ConnectedProvider({ provider, actions }: RowProps) {
  const [confirming, setConfirming] = useState(false);
  const oauth = provider.stored === "oauth";
  return (
    <section
      className="flex flex-col gap-4 rounded-lg border p-4"
      aria-label={provider.name}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{provider.name}</h3>
        <Badge variant={provider.error ? "outline" : "secondary"}>
          {provider.error
            ? "Connection error"
            : `Connected · ${oauth ? "OAuth" : "API key"}`}
        </Badge>
      </div>
      {provider.error && (
        <p role="alert" className="text-sm text-destructive">
          {provider.error.message}
        </p>
      )}
      <ActionError provider={provider} error={actions.error} />
      {hasApiKey(provider) && (
        <ApiKeyForm provider={provider} actions={actions} />
      )}
      <div className="flex flex-wrap gap-2">
        <SignInButton provider={provider} actions={actions} />
        <Button
          variant="ghost"
          disabled={actions.pending}
          onClick={() => setConfirming(true)}
        >
          {oauth ? "Log out" : "Remove key"}
        </Button>
      </div>
      <Confirm
        open={confirming}
        title={`Disconnect ${provider.name}?`}
        description="This removes the saved credential."
        action={oauth ? "Log out" : "Remove key"}
        pending={actions.pending}
        onConfirm={() => void actions.remove().then(() => setConfirming(false))}
        onCancel={() => setConfirming(false)}
      />
      {!provider.error && <ProviderModels provider={provider} />}
    </section>
  );
}

export function ProviderSettings() {
  const { providers, providersError, reload } = useProviders();
  const { ref } = useContract(Providers, {});
  const [pending, setPending] = useState<string>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [login, setLogin] = useState<{
    id: string;
    provider: ProviderStatus;
  }>();
  async function run(
    provider: ProviderStatus,
    action: (providers: NonNullable<typeof ref>) => Promise<unknown>,
  ) {
    setPending(provider.id);
    setErrors((all) => ({ ...all, [provider.id]: "" }));
    try {
      if (!ref) throw new Error("Providers are still loading");
      await action(ref);
      return true;
    } catch (error) {
      setErrors((all) => ({ ...all, [provider.id]: errorMessage(error) }));
      return false;
    } finally {
      setPending(undefined);
    }
  }
  function signIn(provider: ProviderStatus) {
    void run(provider, async (r) => {
      const { id } = await r.startLogin(
        { provider: provider.id },
        BACKGROUND_CONTEXT,
      );
      setLogin({ id, provider });
    });
  }
  const actions = (provider: ProviderStatus): Actions => ({
    pending: pending === provider.id,
    error: errors[provider.id] ?? "",
    saveKey: (key) =>
      run(provider, (r) =>
        r.setApiKey({ provider: provider.id, key }, BACKGROUND_CONTEXT),
      ),
    signIn: () => signIn(provider),
    remove: () =>
      run(provider, (r) =>
        r.logout({ provider: provider.id }, BACKGROUND_CONTEXT),
      ),
  });
  const connected = providers?.filter((p) => p.stored) ?? [];
  const available = providers?.filter((p) => !p.stored) ?? [];
  return (
    <div className="mt-6 flex max-w-2xl flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Add an API key or sign in to connect a provider. Credentials stay on
        your computer.
      </p>
      {providersError && (
        <div role="alert">
          <p>{providersError}</p>
          <Button variant="outline" onClick={reload}>
            Try again
          </Button>
        </div>
      )}
      {!providers && !providersError && (
        <p role="status">
          <Spinner />
          Loading providers…
        </p>
      )}
      {connected.length > 0 && (
        <section
          aria-label="Connected providers"
          className="flex flex-col gap-4"
        >
          <h2 className="text-sm font-medium">Connected</h2>
          {connected.map((provider) => (
            <ConnectedProvider
              key={provider.id}
              provider={provider}
              actions={actions(provider)}
            />
          ))}
        </section>
      )}
      {available.length > 0 && (
        <section
          aria-label="Available providers"
          className="flex flex-col gap-2"
        >
          <h2 className="text-sm font-medium">Available</h2>
          {available.map((provider) => (
            <AvailableProvider
              key={provider.id}
              provider={provider}
              actions={actions(provider)}
            />
          ))}
        </section>
      )}
      {login && (
        <ProviderLogin
          key={login.id}
          loginId={login.id}
          providerName={login.provider.name}
          onClose={() => setLogin(undefined)}
          onRetry={() => signIn(login.provider)}
        />
      )}
    </div>
  );
}
