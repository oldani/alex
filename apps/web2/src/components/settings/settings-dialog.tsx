import { X } from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import { For, Match, Switch, useContext } from "solid-js";
import { LayoutContext } from "@/components/layout/layout-context";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { NavTab, Tabs, TabsList, TabsPanel } from "@/components/ui/tabs";
import { createViewStack, ViewStack } from "@/components/ui/view-stack";
import { AppStateContext, type SettingsSection } from "@/state/app-state";
import { AddDevice } from "./add-device";
import { DeviceDetail, DevicesSettings } from "./devices";
import { GeneralSettings } from "./general";
import { ProjectsSettings } from "./projects";
import { ProviderDetail } from "./provider-detail";
import { ProvidersSettings } from "./providers";
import { SignIn } from "./sign-in";
import { SettingsStackContext, type SettingsView } from "./settings-view";
import { WorktreesSettings } from "./worktrees";

const sections: {
  value: SettingsSection;
  label: string;
  body: () => JSX.Element;
}[] = [
  { value: "general", label: "General", body: () => <GeneralSettings /> },
  { value: "providers", label: "Providers", body: () => <ProvidersSettings /> },
  { value: "projects", label: "Projects", body: () => <ProjectsSettings /> },
  { value: "worktrees", label: "Worktrees", body: () => <WorktreesSettings /> },
  { value: "devices", label: "Devices", body: () => <DevicesSettings /> },
];

/** Settings: sections on the left, rows on the right, and detail pages stacked over a section. */
export function SettingsDialog() {
  const state = useContext(AppStateContext);
  const layout = useContext(LayoutContext);
  const stack = createViewStack<SettingsView>();
  const close = () => state.closeDialog();
  return (
    <Dialog
      open={state.store.ui.dialog === "settings"}
      instant={state.store.ui.dialogInstant}
      onOpenChange={(open, details) => {
        if (open) return;
        if (details.reason === "escape-key" && stack.depth() > 0) {
          details.cancel();
          stack.back();
          return;
        }
        close();
      }}
      onOpenChangeComplete={(open) => {
        if (open) return;
        stack.clear();
        document
          .getElementById(layout.isPhone() ? "toggle-sidebar" : "open-settings")
          ?.focus();
      }}
    >
      <DialogContent
        finalFocus="none"
        class="fixed inset-0 m-auto flex h-125 max-h-[calc(100dvh-2rem)] w-full max-w-3xl overflow-hidden rounded-4xl max-md:h-dvh max-md:max-h-none max-md:max-w-none max-md:flex-col max-md:rounded-none"
      >
        <Tabs
          orientation="vertical"
          value={state.store.ui.settingsSection}
          onValueChange={(value) => {
            if (!value) return;
            stack.clear();
            state.setStore((s) => {
              s.ui.settingsSection = value as SettingsSection;
            });
          }}
          class="flex min-h-0 flex-1 max-md:flex-col"
        >
          <nav class="flex w-50 shrink-0 flex-col gap-0.5 border-r border-border bg-sidebar p-2.5 max-md:w-auto max-md:flex-row max-md:overflow-x-auto max-md:border-r-0 max-md:border-b max-md:pt-safe">
            <DialogTitle class="px-2.5 pt-1.5 pb-2 text-sm font-semibold max-md:sr-only">
              Settings
            </DialogTitle>
            <TabsList
              aria-label="Settings sections"
              class="flex flex-col gap-0.5 max-md:flex-row"
            >
              <For each={sections}>
                {(section) => (
                  <NavTab value={section.value}>{section.label}</NavTab>
                )}
              </For>
            </TabsList>
          </nav>
          <SettingsStackContext value={stack}>
            <ViewStack
              stack={stack}
              class="min-w-0 flex-1"
              onClose={close}
              closeLabel="Close settings"
              root={
                <div class="flex min-h-0 flex-1 flex-col">
                  <For each={sections}>
                    {(section) => (
                      <TabsPanel
                        value={section.value}
                        class="flex min-h-0 flex-1 flex-col outline-none"
                      >
                        <div class="flex shrink-0 items-center gap-2 px-6 pt-3.5 pb-2.5">
                          <h2 class="flex-1 text-base leading-none font-medium">
                            {section.label}
                          </h2>
                          <IconButton
                            label="Close settings"
                            size="sm"
                            onClick={close}
                          >
                            <X />
                          </IconButton>
                        </div>
                        <div
                          data-view-scroll
                          class="min-h-0 flex-1 overflow-auto overscroll-contain px-6 pb-6 pb-safe"
                        >
                          {section.body()}
                        </div>
                      </TabsPanel>
                    )}
                  </For>
                </div>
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
                </Switch>
              )}
            </ViewStack>
          </SettingsStackContext>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
