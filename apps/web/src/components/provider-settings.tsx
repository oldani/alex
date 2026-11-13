import { useState } from "react";
import { cn } from "@/lib/utils";
import {
  providerList,
  providerEnvHint,
} from "@/features/providers/provider-list";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import type { ProviderStatus } from "../../../backend/plugins/providers/contract";
import { errorMessage } from "@/lib/api";
import { useContract } from "@/lib/chord";
import { Providers } from "../../../backend/plugins/providers/contract";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { useProviders } from "@/features/providers/use-providers";
import { ProviderLogin } from "@/components/provider-login";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
} from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

function ProviderRow({
  provider,
  available = false,
}: {
  provider: ProviderStatus;
  available?: boolean;
}) {
  const [keyOpen, setKeyOpen] = useState(false);
  const [key, setKey] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [loginId, setLoginId] = useState<string>();
  const [confirm, setConfirm] = useState<"replace" | "remove">();
  const { ref } = useContract(Providers, {});
  async function save() {
    setPending(true);
    setError("");
    setConfirm(undefined);
    try {
      if (!ref) throw new Error("Providers are still loading");
      await ref.setApiKey({ provider: provider.id, key }, BACKGROUND_CONTEXT);
      setKey("");
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }
  async function login() {
    setPending(true);
    setError("");
    try {
      if (!ref) throw new Error("Providers are still loading");
      const result = await ref.startLogin(
        { provider: provider.id },
        BACKGROUND_CONTEXT,
      );
      setLoginId(result.id);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }
  async function remove() {
    setPending(true);
    setError("");
    setConfirm(undefined);
    try {
      if (!ref) throw new Error("Providers are still loading");
      await ref.logout({ provider: provider.id }, BACKGROUND_CONTEXT);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }
  const source =
    provider.active?.type === "oauth" ? "OAuth" : provider.active?.source;
  const env = !provider.stored && !!provider.active;
  return (
    <Collapsible
      open={!available || keyOpen}
      onOpenChange={setKeyOpen}
      render={
        <section
          className={cn(
            "flex flex-col gap-4",
            available ? "py-2" : "rounded-lg border p-4",
          )}
          aria-label={provider.name}
        />
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-medium">{provider.name}</h3>
          {available && providerEnvHint(provider.id) && (
            <p className="break-all text-xs text-muted-foreground">
              {providerEnvHint(provider.id)}
            </p>
          )}
        </div>
        {available ? (
          <div className="flex flex-wrap gap-2">
            {provider.methods.some((m) => m.type === "api_key") && (
              <CollapsibleTrigger
                render={
                  <Button variant="outline" size="sm" disabled={pending} />
                }
              >
                Add API key
              </CollapsibleTrigger>
            )}
            {provider.methods
              .filter((m) => m.type === "oauth")
              .map((method) => (
                <Button
                  key={method.type}
                  variant="outline"
                  size="sm"
                  disabled={pending}
                  onClick={() => void login()}
                >
                  {method.loginLabel ?? "Sign in"}
                </Button>
              ))}
          </div>
        ) : (
          <Badge
            variant={
              provider.active && !provider.error ? "secondary" : "outline"
            }
          >
            {provider.error
              ? "Connection error"
              : provider.active
                ? `Connected · ${source}`
                : "Not connected"}
          </Badge>
        )}
      </div>
      {available && error && !keyOpen && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {provider.error && (
        <p role="alert" className="text-sm text-destructive">
          {provider.error.message}
        </p>
      )}
      {env && (
        <p className="text-sm text-muted-foreground">
          From environment variable {provider.active?.source}
        </p>
      )}
      {provider.methods.some((m) => m.type === "api_key") && (
        <CollapsibleContent>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (provider.stored === "oauth") setConfirm("replace");
              else void save();
            }}
          >
            <FieldGroup>
              <Field data-invalid={!!error}>
                <FieldLabel htmlFor={`key-${provider.id}`}>API key</FieldLabel>
                <div className="flex flex-wrap gap-2">
                  <Input
                    id={`key-${provider.id}`}
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    value={key}
                    onChange={(e) => setKey(e.target.value)}
                    aria-invalid={!!error}
                    aria-describedby={
                      error ? `error-${provider.id}` : undefined
                    }
                    className="min-w-0 flex-1"
                  />
                  <Button type="submit" disabled={pending || !key.trim()}>
                    {pending && <Spinner />}Save key
                  </Button>
                </div>
                {error && (
                  <FieldDescription id={`error-${provider.id}`} role="alert">
                    {error}
                  </FieldDescription>
                )}
              </Field>
            </FieldGroup>
          </form>
        </CollapsibleContent>
      )}
      {!available && (
        <div className="flex flex-wrap gap-2">
          {provider.methods
            .filter((m) => m.type === "oauth")
            .map((method) => (
              <Button
                key={method.type}
                variant="outline"
                disabled={pending}
                onClick={() => void login()}
              >
                {method.loginLabel ?? "Sign in"}
              </Button>
            ))}
          {provider.stored && (
            <Button
              variant="ghost"
              disabled={pending}
              onClick={() => setConfirm("remove")}
            >
              {provider.stored === "oauth" ? "Log out" : "Remove key"}
            </Button>
          )}
        </div>
      )}
      {loginId && (
        <ProviderLogin
          key={loginId}
          loginId={loginId}
          providerName={provider.name}
          onClose={() => setLoginId(undefined)}
          onRetry={() => void login()}
        />
      )}
      <Dialog
        open={!!confirm}
        onOpenChange={(open) => {
          if (!open) setConfirm(undefined);
        }}
      >
        <DialogContent>
          <DialogTitle>
            {confirm === "replace"
              ? `Replace ${provider.name} sign-in?`
              : `Disconnect ${provider.name}?`}
          </DialogTitle>
          <DialogDescription>
            {confirm === "replace"
              ? "Saving this API key replaces your subscription sign-in. You can sign in again later."
              : "This removes the saved credential. Environment keys will still work."}
          </DialogDescription>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirm(undefined)}>
              Cancel
            </Button>
            <Button
              disabled={pending}
              onClick={() => void (confirm === "replace" ? save() : remove())}
            >
              {confirm === "replace"
                ? "Replace sign-in"
                : provider.stored === "oauth"
                  ? "Log out"
                  : "Remove key"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Collapsible>
  );
}
export function ProviderSettings() {
  const { providers, providersError: error, reload } = useProviders();
  const { connected, available } = providerList(providers ?? []);
  return (
    <div className="mt-6 flex max-w-2xl flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Add an API key or sign in to connect a provider. Credentials stay on
        your computer.
      </p>
      {error && (
        <div role="alert">
          <p>{error}</p>
          <Button variant="outline" onClick={reload}>
            Try again
          </Button>
        </div>
      )}
      {!providers && !error && (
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
            <ProviderRow key={provider.id} provider={provider} />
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
            <ProviderRow key={provider.id} provider={provider} available />
          ))}
        </section>
      )}
    </div>
  );
}
