import type { ModelInfo } from "@plugins/providers/contract";
import {
  createMemo,
  createSignal,
  For,
  Show,
  until,
  useContext,
} from "solid-js";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ViewPage } from "@/components/ui/view-stack";
import { errorText } from "@/lib/errors";
import { AppStateContext } from "@/state/app-state";
import { providerState } from "./providers";
import { ErrorLine, SettingGroup, SettingRow } from "./row";
import { SettingsStackContext } from "./settings-view";

/** One provider: its API key, its sign-in methods, the models the pickers list, and Sign out. */
export function ProviderDetail(props: { id: string }) {
  const state = useContext(AppStateContext);
  const stack = useContext(SettingsStackContext);
  const providers = state.data.providers;
  const provider = createMemo(() =>
    providers.statuses()?.find((p) => p.id === props.id),
  );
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
      <div class="min-h-0 flex-1 overflow-auto overscroll-contain px-6 pb-6">
        <Show when={provider()}>
          {(p) => (
            <>
              <p class="py-3 text-xs text-subtle-foreground">
                {providerState(p())}
              </p>
              <ErrorLine>{error()}</ErrorLine>
              <SettingGroup title="Connect">
                <Show when={p().methods.some((m) => m.type === "api_key")}>
                  <form
                    class="flex items-end gap-2 border-t border-border py-3 first:border-t-0"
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
                <For
                  each={p().methods.filter((m) => m.type === "oauth")}
                  keyed={(m) => m.name}
                >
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
                        {`Sign in with ${method().name}`}
                      </Button>
                    </SettingRow>
                  )}
                </For>
              </SettingGroup>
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
              <div class="flex flex-wrap items-center gap-2 pt-4">
                <Button
                  size="sm"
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
                </Button>
                <Show when={p().stored}>
                  <Button
                    size="sm"
                    variant="ghost"
                    class="text-destructive"
                    onClick={() => run(providers.logout(props.id))}
                  >
                    Sign out
                  </Button>
                </Show>
              </div>
              <Show when={note()}>
                <p role="status" class="pt-2 text-xs text-muted-foreground">
                  {note()}
                </p>
              </Show>
            </>
          )}
        </Show>
      </div>
    </ViewPage>
  );
}
