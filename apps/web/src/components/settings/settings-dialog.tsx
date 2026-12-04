import {
  ChevronLeft,
  ChevronRight,
  FolderGit2,
  GitBranch,
  Plug,
  Server,
  Settings2,
  Smartphone,
  X,
} from "@lucide/solid";
import { createEffect, For, Match, Show, Switch, useContext } from "solid-js";
import { UnstyledButton } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { createViewStack, ViewStack } from "@/components/ui/view-stack";
import { AppStateContext } from "@/state/app-state";
import type { SettingsSection } from "@/state/dialogs";
import { AddDevice } from "./add-device";
import { DeviceDetail, DevicesSettings } from "./devices";
import { GeneralSettings } from "./general";
import { McpSettings } from "./mcp";
import { McpServerDetail } from "./mcp-detail";
import { McpServerForm } from "./mcp-form";
import { McpImport } from "./mcp-import";
import { ProjectsSettings } from "./projects";
import { ProviderDetail } from "./provider-detail";
import { ProvidersSettings } from "./providers";
import { SettingGroup, settingLink } from "./row";
import { SignIn } from "./sign-in";
import { SettingsStackContext, type SettingsView } from "./settings-view";
import { WorktreesSettings } from "./worktrees";

const sections = {
  general: {
    label: "General",
    description: "Default model and conversation behavior",
    icon: Settings2,
    body: GeneralSettings,
  },
  providers: {
    label: "Providers",
    description: "Connections, credentials, and models",
    icon: Plug,
    body: ProvidersSettings,
  },
  projects: {
    label: "Projects",
    description: "Folders Alex can work in",
    icon: FolderGit2,
    body: ProjectsSettings,
  },
  worktrees: {
    label: "Worktrees",
    description: "Separate Git checkouts",
    icon: GitBranch,
    body: WorktreesSettings,
  },
  mcp: {
    label: "MCP servers",
    description: "Tools from external servers",
    icon: Server,
    body: McpSettings,
  },
  devices: {
    label: "Devices",
    description: "Manage signed-in devices",
    icon: Smartphone,
    body: DevicesSettings,
  },
} satisfies Record<SettingsSection, unknown>;

const order: SettingsSection[] = [
  "general",
  "providers",
  "projects",
  "worktrees",
  "mcp",
  "devices",
];

export function SettingsDialog() {
  const { dialogs, layout } = useContext(AppStateContext);
  const stack = createViewStack<SettingsView>();
  const open = () => dialogs.current() === "settings";
  const section = () =>
    dialogs.section() ?? (layout.isPhone() ? null : "general");
  let shell: HTMLDivElement | undefined;
  let returnTo: SettingsSection | null = null;
  let focusPage = false;

  createEffect(section, (value) => {
    if (!focusPage) return;
    focusPage = false;
    shell
      ?.querySelector<HTMLElement>(
        value
          ? "[data-settings-title]"
          : `[data-settings-section="${returnTo}"]`,
      )
      ?.focus();
  });

  const showSection = (next: SettingsSection) => {
    stack.clear();
    focusPage = layout.isPhone();
    dialogs.showSection(next);
  };
  const back = () => {
    if (stack.depth() > 0) {
      stack.back();
      return true;
    }
    const current = section();
    if (!layout.isPhone() || !current) return false;
    returnTo = current;
    focusPage = true;
    dialogs.showSection(null);
    return true;
  };

  return (
    <Dialog
      open={open()}
      instant={dialogs.instant()}
      onOpenChange={(next, details) => {
        if (next) return;
        if (details.reason === "escape-key" && back()) {
          details.cancel();
          return;
        }
        dialogs.close();
      }}
      onOpenChangeComplete={(next) => {
        if (next) return;
        stack.clear();
        focusPage = false;
        document
          .getElementById(layout.isPhone() ? "toggle-sidebar" : "open-settings")
          ?.focus();
      }}
    >
      <DialogContent
        finalFocus="none"
        class="fixed inset-0 m-auto flex h-160 max-h-[calc(100dvh-4rem)] w-[calc(100%-4rem)] max-w-220 overflow-hidden rounded-4xl bg-background! text-foreground max-md:h-dvh max-md:max-h-none max-md:w-full max-md:max-w-none max-md:rounded-none max-md:border-0 max-md:ring-0"
      >
        <DialogTitle class="sr-only">Settings</DialogTitle>
        <div
          ref={shell}
          class="flex min-h-0 min-w-0 flex-1 max-md:pt-safe max-md:pr-[env(safe-area-inset-right)] max-md:pl-[env(safe-area-inset-left)]"
        >
          <Show when={!layout.isPhone()}>
            <nav
              aria-label="Settings sections"
              class="flex w-56 shrink-0 flex-col gap-1 overflow-y-auto overscroll-contain border-e border-sidebar-border bg-sidebar p-3"
            >
              <p class="px-2.5 pt-3 pb-2 text-base font-semibold">Settings</p>
              <For each={order}>
                {(id) => {
                  const Icon = sections[id].icon;
                  return (
                    <UnstyledButton
                      aria-current={section() === id ? "page" : undefined}
                      onClick={() => showSection(id)}
                      class="flex min-h-9 cursor-default items-center gap-2 rounded-xl px-2.5 text-start text-sm font-medium text-subtle-foreground transition-hover hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-[current=page]:bg-selection aria-[current=page]:text-foreground pointer-coarse:min-h-11"
                    >
                      <Icon size={16} aria-hidden="true" />
                      {sections[id].label}
                    </UnstyledButton>
                  );
                }}
              </For>
            </nav>
          </Show>
          <SettingsStackContext value={stack}>
            <ViewStack
              stack={stack}
              class="min-w-0 flex-1"
              onClose={dialogs.close}
              closeLabel="Close settings"
              root={
                <>
                  <header class="grid h-12 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 px-2">
                    <Show when={layout.isPhone() && section()}>
                      <UnstyledButton
                        onClick={() => {
                          back();
                        }}
                        class="col-start-1 row-start-1 flex h-8 min-w-0 cursor-default items-center gap-0.5 justify-self-start rounded-2xl px-1.5 text-sm text-link transition-hover hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11"
                      >
                        <ChevronLeft
                          size={16}
                          class="shrink-0 rtl:rotate-180"
                          aria-hidden="true"
                        />
                        <span class="truncate">Settings</span>
                      </UnstyledButton>
                    </Show>
                    <Show when={section()} keyed>
                      {(id) => (
                        <h2
                          tabindex="-1"
                          data-settings-title=""
                          class="col-start-2 row-start-1 text-center text-sm font-semibold outline-none"
                        >
                          {sections[id].label}
                        </h2>
                      )}
                    </Show>
                    <IconButton
                      label="Close settings"
                      size="lg"
                      class="col-start-3 row-start-1 justify-self-end"
                      onClick={dialogs.close}
                    >
                      <X />
                    </IconButton>
                  </header>
                  <Show
                    when={section()}
                    keyed
                    fallback={
                      <div class="settings-scroll">
                        <h2 class="text-3xl font-semibold tracking-tight">
                          Settings
                        </h2>
                        <SettingGroup>
                          <nav
                            aria-label="Settings sections"
                            class="flex flex-col divide-y divide-border"
                          >
                            <For each={order}>
                              {(id) => {
                                const Icon = sections[id].icon;
                                return (
                                  <UnstyledButton
                                    data-settings-section={id}
                                    aria-label={sections[id].label}
                                    aria-describedby={`settings-summary-${id}`}
                                    onClick={() => showSection(id)}
                                    class={settingLink}
                                  >
                                    <span class="grid size-8 shrink-0 place-items-center rounded-2xl bg-secondary">
                                      <Icon size={16} aria-hidden="true" />
                                    </span>
                                    <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                                      <span>{sections[id].label}</span>
                                      <span
                                        id={`settings-summary-${id}`}
                                        class="text-xs text-muted-foreground"
                                      >
                                        {sections[id].description}
                                      </span>
                                    </span>
                                    <ChevronRight
                                      size={16}
                                      class="shrink-0 text-muted-foreground rtl:rotate-180"
                                      aria-hidden="true"
                                    />
                                  </UnstyledButton>
                                );
                              }}
                            </For>
                          </nav>
                        </SettingGroup>
                      </div>
                    }
                  >
                    {(id) => {
                      const Body = sections[id].body;
                      return (
                        <div class="settings-scroll">
                          <Body />
                        </div>
                      );
                    }}
                  </Show>
                </>
              }
            >
              {(view) => (
                <Switch>
                  <Match when={view.kind === "provider" && view}>
                    {(v) => <ProviderDetail id={v().id} />}
                  </Match>
                  <Match when={view.kind === "sign-in" && view}>
                    {(v) => (
                      <SignIn provider={v().provider} login={v().login} />
                    )}
                  </Match>
                  <Match when={view.kind === "device" && view}>
                    {(v) => <DeviceDetail id={v().id} />}
                  </Match>
                  <Match when={view.kind === "add-device"}>
                    <AddDevice />
                  </Match>
                  <Match when={view.kind === "mcp-server" && view}>
                    {(v) => <McpServerDetail name={v().name} />}
                  </Match>
                  <Match when={view.kind === "mcp-form" && view}>
                    {(v) => <McpServerForm name={v().name} />}
                  </Match>
                  <Match when={view.kind === "mcp-import"}>
                    <McpImport />
                  </Match>
                </Switch>
              )}
            </ViewStack>
          </SettingsStackContext>
        </div>
      </DialogContent>
    </Dialog>
  );
}
