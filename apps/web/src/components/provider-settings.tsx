import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "cn";
import { Providers, type ProviderStatus } from "@plugins/providers/contract";
import { errorMessage } from "@/lib/api";
import { useContract } from "@/lib/chord";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { useProviders } from "@/features/providers/use-providers";
import { useSettingsNav } from "@/features/settings/navigation";
import { SettingsGroup } from "@/components/settings-section";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Avatar, AvatarBadge, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";

const contextLabel = (tokens: number) =>
  tokens >= 1_000_000
    ? `${Math.round(tokens / 100_000) / 10}M context`
    : `${Math.round(tokens / 1000)}K context`;
const oauthOf = (provider: ProviderStatus) =>
  provider.methods.find((m) => m.type === "oauth");
const takesKey = (provider: ProviderStatus) =>
  provider.methods.some((m) => m.type === "api_key");

/** A provider's monogram, with a dot while it is connected (destructive when it needs attention). */
export function ProviderAvatar({
  provider,
  className,
}: {
  provider: ProviderStatus;
  className?: string;
}) {
  const words = provider.name.split(/\s+/);
  const initials =
    words.length > 1
      ? `${words[0]?.[0] ?? ""}${words[1]?.[0] ?? ""}`
      : provider.name.slice(0, 1);
  return (
    <Avatar
      className={cn(
        "rounded-lg after:rounded-[inherit] after:border-0",
        className,
      )}
    >
      <AvatarFallback className="rounded-[inherit] text-xs font-semibold text-foreground/80">
        {initials.toUpperCase()}
      </AvatarFallback>
      {provider.stored && (
        <AvatarBadge
          role="img"
          aria-label={provider.error ? "Needs attention" : "Connected"}
          className={cn(
            "ring-background dark:ring-card",
            provider.error && "bg-destructive",
          )}
        />
      )}
    </Avatar>
  );
}

function ProviderRow({ provider }: { provider: ProviderStatus }) {
  const nav = useSettingsNav();
  const { models } = useProviders();
  const own = models?.filter((m) => m.provider === provider.id) ?? [];
  const on = own.filter((m) => m.enabled).length;
  const detail = !provider.stored
    ? [oauthOf(provider) && "Sign in", takesKey(provider) && "API key"]
        .filter(Boolean)
        .join(" or ")
    : provider.error
      ? "Needs reconnecting"
      : provider.stored === "oauth"
        ? "Signed in with subscription"
        : "API key";
  const value = !provider.stored
    ? "Connect"
    : provider.error || !own.length
      ? undefined
      : on === own.length
        ? "All models"
        : `${on} of ${own.length}`;
  return (
    <Item
      render={
        // oxlint-disable-next-line jsx-a11y/control-has-associated-label -- Base UI renders this Item's visible title inside the button.
        <button
          type="button"
          onClick={() =>
            nav.open({ kind: "provider", id: provider.id }, provider.name)
          }
        />
      }
    >
      <ItemMedia>
        <ProviderAvatar provider={provider} />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle>{provider.name}</ItemTitle>
        <ItemDescription>{detail}</ItemDescription>
      </ItemContent>
      <ItemActions className="text-base text-muted-foreground">
        {value}
        <ChevronRight
          aria-hidden="true"
          className="size-4.5 text-muted-foreground/60"
        />
      </ItemActions>
    </Item>
  );
}

export function ProviderSettings() {
  const { providers, providersError, reload } = useProviders();
  const connected = providers?.filter((p) => p.stored) ?? [];
  const available = providers?.filter((p) => !p.stored) ?? [];
  return (
    <>
      {providersError && (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-col items-start gap-3">
            {providersError}
            <Button variant="outline" onClick={reload}>
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {!providers && !providersError && (
        <p
          role="status"
          className="flex items-center gap-2 px-1 text-base text-muted-foreground"
        >
          <Spinner />
          Loading providers…
        </p>
      )}
      {connected.length > 0 && (
        <SettingsGroup
          title="Connected"
          description="Credentials stay on your computer."
        >
          {connected.map((provider) => (
            <ProviderRow key={provider.id} provider={provider} />
          ))}
        </SettingsGroup>
      )}
      {available.length > 0 && (
        <SettingsGroup
          title="Available"
          description={
            connected.length
              ? undefined
              : "Add an API key or sign in to connect a provider. Credentials stay on your computer."
          }
        >
          {available.map((provider) => (
            <ProviderRow key={provider.id} provider={provider} />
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
      title="Models"
      description={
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
          />
        </div>
      )}
      <Item>
        <ItemContent>
          <ItemTitle>All models</ItemTitle>
        </ItemContent>
        <ItemActions>
          <Switch
            aria-label="All models"
            checked={enabled.length === own.length}
            onCheckedChange={(on) => set(on ? null : [])}
          />
        </ItemActions>
      </Item>
      {shown.length ? (
        shown.map((m) => (
          <Item key={m.id}>
            <ItemContent className="min-w-0">
              <ItemTitle>{m.name}</ItemTitle>
              <ItemDescription>{contextLabel(m.contextWindow)}</ItemDescription>
            </ItemContent>
            <ItemActions>
              <Switch
                aria-label={m.name}
                checked={m.enabled}
                onCheckedChange={(on) => toggle(m.id, on)}
              />
            </ItemActions>
          </Item>
        ))
      ) : (
        <Item>
          <ItemDescription>No models match “{query.trim()}”.</ItemDescription>
        </Item>
      )}
    </SettingsGroup>
  );
}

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
    <AlertDialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={pending}
            onClick={onConfirm}
          >
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** One provider: how it connects, which of its models the pickers list, and disconnecting. */
export function ProviderPage({ id }: { id: string }) {
  const nav = useSettingsNav();
  const { providers } = useProviders();
  const { ref } = useContract(Providers, {});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [key, setKey] = useState("");
  const [confirm, setConfirm] = useState<"replace" | "disconnect">();
  const [refreshed, setRefreshed] = useState("");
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
      setConfirm(undefined);
    }
  }
  const saveKey = async () => {
    if (
      await run((r) => r.setApiKey({ provider: id, key }, BACKGROUND_CONTEXT))
    )
      setKey("");
  };
  const refreshModels = () =>
    run(async (r) => {
      setRefreshed("");
      const { failed } = await r.refreshModels(BACKGROUND_CONTEXT);
      if (failed.length)
        throw new Error(
          `Couldn’t refresh ${failed.join(", ")}. Showing the models Alex already has.`,
        );
      setRefreshed("Models are up to date.");
    });
  const oauth = oauthOf(provider);
  const stored = provider.stored;
  return (
    <>
      <div className="flex flex-col items-center gap-2 pt-1 text-center">
        <ProviderAvatar
          provider={provider}
          className="size-14 rounded-2xl *:data-[slot=avatar-fallback]:bg-background *:data-[slot=avatar-fallback]:text-lg dark:*:data-[slot=avatar-fallback]:bg-card"
        />
        <p className="text-base text-muted-foreground">
          {stored === "oauth"
            ? "Signed in with your subscription"
            : stored === "api_key"
              ? "Connected with an API key"
              : "Not connected"}
        </p>
      </div>
      {provider.error && (
        <Alert variant="destructive">
          <AlertDescription>{provider.error.message}</AlertDescription>
        </Alert>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {oauth && (stored !== "oauth" || provider.error) && (
        <SettingsGroup
          description={
            stored === "api_key"
              ? "Signing in replaces the saved API key."
              : "Opens the provider’s sign-in page. On your phone, paste the code or page address back here."
          }
        >
          <Button
            variant="ghost"
            className="font-medium text-primary"
            disabled={pending}
            onClick={() =>
              void run(async (r) => {
                const { id: loginId } = await r.startLogin(
                  { provider: id },
                  BACKGROUND_CONTEXT,
                );
                nav.open({ kind: "sign-in", provider: id, loginId }, "Sign in");
              })
            }
          >
            {pending && <Spinner data-icon="inline-start" />}
            {oauth.loginLabel ?? "Sign in"}
          </Button>
        </SettingsGroup>
      )}
      {takesKey(provider) && (
        <SettingsGroup
          title={stored === "api_key" ? "Replace API key" : "API key"}
          description={
            stored === "oauth"
              ? "Saving a key replaces your subscription sign-in."
              : undefined
          }
        >
          <form
            className="flex gap-2 p-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (stored === "oauth") setConfirm("replace");
              else void saveKey();
            }}
          >
            <Input
              type="password"
              aria-label={`${provider.name} API key`}
              placeholder="Paste a key"
              autoComplete="off"
              spellCheck={false}
              value={key}
              aria-invalid={!!error || undefined}
              onChange={(e) => setKey(e.target.value)}
              className="min-w-0 flex-1"
            />
            <Button type="submit" disabled={pending || !key.trim()}>
              Save
            </Button>
          </form>
        </SettingsGroup>
      )}
      {stored && !provider.error && <ProviderModels provider={provider} />}
      {stored && !provider.error && (
        <SettingsGroup
          description={
            refreshed ? (
              <span role="status">{refreshed}</span>
            ) : (
              "Alex checks for new models every few hours."
            )
          }
        >
          <Button
            variant="ghost"
            className="font-medium text-primary"
            disabled={pending}
            onClick={() => void refreshModels()}
          >
            {pending && <Spinner data-icon="inline-start" />}
            Refresh models
          </Button>
        </SettingsGroup>
      )}
      {stored && (
        <SettingsGroup>
          <Button
            variant="ghost"
            className="text-destructive"
            disabled={pending}
            onClick={() => setConfirm("disconnect")}
          >
            {stored === "oauth" ? "Log out" : "Remove key"}
          </Button>
        </SettingsGroup>
      )}
      <Confirm
        open={confirm === "replace"}
        title={`Replace ${provider.name} sign-in?`}
        description="Saving this API key replaces your subscription sign-in. You can sign in again later."
        action="Replace sign-in"
        pending={pending}
        onConfirm={() => void saveKey()}
        onCancel={() => setConfirm(undefined)}
      />
      <Confirm
        open={confirm === "disconnect"}
        title={`Disconnect ${provider.name}?`}
        description="This removes the saved credential. Its models leave the pickers until you connect again."
        action={stored === "oauth" ? "Log out" : "Remove key"}
        pending={pending}
        onConfirm={() =>
          void run((r) => r.logout({ provider: id }, BACKGROUND_CONTEXT)).then(
            (ok) => {
              if (ok) nav.back();
            },
          )
        }
        onCancel={() => setConfirm(undefined)}
      />
    </>
  );
}
