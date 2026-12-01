import { Files, GitCompare, Menu, PanelLeft } from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import { children, Show, useContext } from "solid-js";
import { IconButton } from "@/components/ui/icon-button";
import { AppStateContext } from "@/state/app-state";
import type { PanelTab } from "@/state/right-panel";

/** `children` replace the title, such as an open conversation's header. */
export function TopBar(props: { title: string; children?: JSX.Element }) {
  const state = useContext(AppStateContext);
  const { layout, panel } = state;
  const header = children(() => props.children);
  const changes = () => state.checkout.changes()?.length ?? 0;
  const showing = (tab: PanelTab) =>
    panel.showing("files") && panel.tab() === tab;
  return (
    <header class="flex h-12 shrink-0 items-center gap-1 border-b border-border px-2 pt-safe">
      <IconButton
        id="toggle-sidebar"
        label="Toggle sidebar"
        aria-pressed={layout.sidebarOpen() ? "true" : "false"}
        onClick={() => layout.toggleSidebar()}
      >
        <Show when={layout.isPhone()} fallback={<PanelLeft />}>
          <Menu />
        </Show>
      </IconButton>
      <Show
        when={header()}
        fallback={
          <>
            <span class="hidden min-w-0 truncate px-1 text-sm text-subtle-foreground md:inline">
              {props.title}
            </span>
            <span class="flex-1" />
          </>
        }
      >
        {header()}
      </Show>
      <IconButton
        id="toggle-panel"
        label="Files"
        aria-pressed={showing("files") ? "true" : "false"}
        class="aria-pressed:bg-accent aria-pressed:text-foreground"
        onClick={() => panel.toggleTab("files")}
      >
        <Files />
      </IconButton>
      <span class="relative inline-flex">
        <IconButton
          id="toggle-changes"
          label="Changes"
          aria-pressed={showing("changes") ? "true" : "false"}
          class="aria-pressed:bg-accent aria-pressed:text-foreground"
          onClick={() => panel.toggleTab("changes")}
        >
          <GitCompare />
        </IconButton>
        <Show when={changes() > 0}>
          <span
            aria-hidden="true"
            class="pointer-events-none absolute -top-0.5 -right-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 font-mono text-xs leading-none text-primary-foreground tabular-nums"
          >
            {changes()}
          </span>
        </Show>
      </span>
    </header>
  );
}
