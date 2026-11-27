import { ChevronRight } from "@lucide/solid";
import type { ProviderStatus } from "@plugins/providers/contract";
import { For, Show, useContext } from "solid-js";
import { UnstyledButton } from "@/components/ui/button";
import { StatusDot } from "@/components/ui/status-dot";
import { AppStateContext } from "@/state/app-state";
import { SettingGroup } from "./row";
import { SettingsStackContext } from "./settings-view";

export const providerState = (provider: ProviderStatus) =>
  provider.error
    ? provider.error.message
    : provider.stored
      ? "Connected"
      : "Not connected";

export function ProvidersSettings() {
  const state = useContext(AppStateContext);
  const stack = useContext(SettingsStackContext);
  return (
    <SettingGroup description="Add an API key or sign in to connect a provider. Credentials stay on your computer.">
      <Show
        when={state.data.providers.statuses()}
        fallback={
          <p class="py-3 text-sm text-muted-foreground">Loading providers…</p>
        }
      >
        {(statuses) => (
          <ul class="flex flex-col">
            <For each={statuses()} keyed={(provider) => provider.id}>
              {(provider) => (
                <li class="border-t border-border first:border-t-0">
                  <UnstyledButton
                    data-provider={provider().id}
                    onClick={() =>
                      stack.open(
                        { kind: "provider", id: provider().id },
                        `[data-provider="${provider().id}"]`,
                      )
                    }
                    class="flex w-full cursor-default items-center gap-3 rounded-xl py-3 text-start text-sm outline-none transition-hover hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/30"
                  >
                    <span class="min-w-0 flex-1 truncate">
                      {provider().name}
                    </span>
                    <span class="flex items-center gap-1.5 text-xs text-subtle-foreground">
                      <Show when={provider().stored && !provider().error}>
                        <StatusDot tone="connected" />
                      </Show>
                      <span class={{ "text-destructive": !!provider().error }}>
                        {providerState(provider())}
                      </span>
                    </span>
                    <ChevronRight size={12} class="text-muted-foreground" />
                  </UnstyledButton>
                </li>
              )}
            </For>
          </ul>
        )}
      </Show>
    </SettingGroup>
  );
}
