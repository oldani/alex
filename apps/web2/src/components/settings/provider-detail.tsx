import type { ModelInfo } from "@plugins/providers/contract";
import {
  createMemo,
  createSignal,
  For,
  Show,
  until,
  useContext,
} from "solid-js";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button, UnstyledButton } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ViewPage } from "@/components/ui/view-stack";
import { errorText } from "@/lib/errors";
import { AppStateContext } from "@/state/app-state";
import { providerState } from "./providers";
import { UsageLimits } from "./usage-limits";
import { ErrorLine, SettingGroup, SettingRow, settingLink } from "./row";
import { SettingsStackContext } from "./settings-view";

/** One provider: its API key, its sign-in methods, the models the pickers list, and Sign out. */
export function ProviderDetail(props: { id: string }) {
  const state = useContext(AppStateContext);
  const stack = useContext(SettingsStackContext);
  const providers = state.data.providers;
  const provider = createMemo(() =>
    providers.statuses()?.find((p) => p.id === props.id),
  );
  const takesKey = () =>
    provider()?.methods.some((method) => method.type === "api_key");
  const oauth = createMemo(() => {
    const status = provider();
    return status && (status.stored !== "oauth" || status.error)
      ? status.methods.filter((method) => method.type === "oauth")
      : [];
  });
  const models = createMemo(() =>
    (providers.models() ?? []).filter((m) => m.provider === props.id),
  );
  const [key, setKey] = createSignal("");
  const [error, setError] = createSignal("");
  const [note, setNote] = createSignal("");
  const run = (work: Promise<unknown>) => {
    setError("");
    return work.catch((failure: unknown) => setError(errorText(failure)));
  };
  /**
   * A model toggle in flight: it shows at once, and the provider's other toggles wait until the server's list reflects
   * it, since each write replaces the whole list.
   */
  const [pending, setPending] = createSignal<{ id: string; on: boolean }>();
  const isEnabled = (info: ModelInfo) => {
    const change = pending();
    return change?.id === info.id ? change.on : info.enabled;
  };
  const toggle = async (info: ModelInfo, on: boolean) => {
    if (pending()) return;
    const ids = models()
      .filter((m) => (m.id === info.id ? on : m.enabled))
      .map((m) => m.id);
    const provider = props.id;
    setPending({ id: info.id, on });
    setError("");
    try {
      await providers.setEnabledModels(
        provider,
        ids.length === models().length ? null : ids,
      );
      await until(
        () => models().find((m) => m.id === info.id)?.enabled === on,
        { timeout: 5000 },
      ).catch(() => {});
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setPending(undefined);
    }
  };
  return (
    <ViewPage title={provider()?.name ?? props.id} mono={false}>
      <div class="settings-scroll">
        <Show when={provider()}>
          {(p) => (
            <>
              <p class="py-3 text-xs text-subtle-foreground">
                {providerState(p())}
              </p>
              <ErrorLine>{error()}</ErrorLine>
              <Show when={takesKey() || oauth().length > 0}>
                <SettingGroup title="Connect">
                  <Show when={takesKey()}>
                    <form
                      class="flex items-end gap-2 border-t border-border px-4 py-3 first:border-t-0"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const value = key().trim();
                        if (!value) return;
                        void run(
                          providers
                            .setApiKey(props.id, value)
                            .then(() => setKey("")),
                        );
                      }}
                    >
                      <Field class="flex min-w-0 flex-1 flex-col gap-1.5">
                        <FieldLabel>{`${p().name} API key`}</FieldLabel>
                        <Input
                          type="password"
                          autocomplete="off"
                          placeholder="Paste a key"
                          value={key()}
                          onValueChange={(value) => setKey(value)}
                        />
                      </Field>
                      <Button type="submit" disabled={!key().trim()}>
                        Save key
                      </Button>
                    </form>
                  </Show>
                  <For each={oauth()} keyed={(m) => m.name}>
                    {(method) => (
                      <SettingRow label={method().name}>
                        <Button
                          size="sm"
                          onClick={() => {
                            const provider = props.id;
                            return run(
                              providers.startLogin(provider).then(({ id }) =>
                                stack.open({
                                  kind: "sign-in",
                                  provider,
                                  login: id,
                                }),
                              ),
                            );
                          }}
                        >
                          {method().loginLabel ??
                            `Sign in with ${method().name}`}
                        </Button>
                      </SettingRow>
                    )}
                  </For>
                </SettingGroup>
              </Show>
              <Show when={p().stored === "oauth"}>
                <UsageLimits providers={providers} provider={props.id} />
              </Show>
              <Show when={models().length > 0}>
                <SettingGroup
                  title="Models"
                  description="The model picker lists only enabled models."
                >
                  <For each={models()} keyed={(m) => m.id}>
                    {(model) => (
                      <SettingRow label={model().name}>
                        <Switch
                          aria-label={`Enable ${model().name}`}
                          checked={isEnabled(model())}
                          disabled={!!pending()}
                          onCheckedChange={(checked) =>
                            toggle(model(), checked)
                          }
                        />
                      </SettingRow>
                    )}
                  </For>
                </SettingGroup>
              </Show>
              <Show when={p().stored && !p().error}>
                <SettingGroup
                  description={
                    <Show
                      when={note()}
                      fallback="Alex checks for new models every few hours."
                    >
                      <span role="status">{note()}</span>
                    </Show>
                  }
                >
                  <UnstyledButton
                    class={[settingLink, "text-link"]}
                    onClick={() => {
                      setNote("");
                      return run(
                        providers
                          .refreshModels()
                          .then(({ failed }) =>
                            setNote(
                              failed.length
                                ? `Couldn’t refresh ${failed.join(", ")}. Showing the models Alex already has.`
                                : "Models are up to date.",
                            ),
                          ),
                      );
                    }}
                  >
                    Refresh models
                  </UnstyledButton>
                </SettingGroup>
              </Show>
              <Show when={p().stored}>
                {(stored) => (
                  <SettingGroup>
                    <AlertDialog>
                      <AlertDialogTrigger
                        class={[settingLink, "text-destructive"]}
                      >
                        {stored() === "oauth" ? "Log out" : "Remove key"}
                      </AlertDialogTrigger>
                      <AlertDialogContent class="flex flex-col gap-3 text-sm">
                        <AlertDialogTitle>
                          Disconnect {p().name}?
                        </AlertDialogTitle>
                        <AlertDialogDescription class="text-subtle-foreground">
                          This removes the saved credential. Its models leave
                          the pickers until you connect again.
                        </AlertDialogDescription>
                        <AlertDialogClose
                          value="confirm"
                          data-agent-confirm="Removes the saved provider credential"
                          action={() => providers.logout(props.id)}
                          render={(closeProps, status) => (
                            <>
                              <ErrorLine>
                                {status.error ? errorText(status.error) : ""}
                              </ErrorLine>
                              <div class="mt-2 flex justify-end gap-2">
                                <AlertDialogClose
                                  render={(cancelProps) => (
                                    <Button {...cancelProps} variant="ghost">
                                      Cancel
                                    </Button>
                                  )}
                                />
                                <Button
                                  {...closeProps}
                                  variant="secondary"
                                  class="text-destructive!"
                                >
                                  {stored() === "oauth"
                                    ? "Log out"
                                    : "Remove key"}
                                </Button>
                              </div>
                            </>
                          )}
                        />
                      </AlertDialogContent>
                    </AlertDialog>
                  </SettingGroup>
                )}
              </Show>
            </>
          )}
        </Show>
      </div>
    </ViewPage>
  );
}
