import { FolderTree, GitCompare, Menu, PanelLeft } from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import { children, Show, useContext } from "solid-js";
import { ConversationToggles } from "@/components/conversation/conversation-header";
import { ConversationScope } from "@/components/conversation/conversation-scope";
import { IconButton } from "@/components/ui/icon-button";
import { ToggleGroup, ToggleIconButton } from "@/components/ui/toggle-group";
import { AppStateContext } from "@/state/app-state";
import type { Aside } from "@/state/right-panel";

/** `children` replace the title, such as an open conversation's header. */
export function TopBar(props: { title: string; children?: JSX.Element }) {
  const state = useContext(AppStateContext);
  const { layout, panel } = state;
  const header = children(() => props.children);
  /** The shown folder's changes: the conversation's own folder on its page, else the selected project's checkout. */
  const changes = () =>
    (state.route.conversationId()
      ? state.conversation()?.folder.files.changes()
      : state.folder.files.changes()
    )?.length ?? 0;
  return (
    <header class="flex h-[calc(--spacing(12)+env(safe-area-inset-top))] shrink-0 items-center gap-1 border-b border-border px-2 pt-safe">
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
      <ToggleGroup
        aria-label="Right column"
        value={layout.panelOpen() ? [panel.shownKind()] : []}
        onValueChange={(value) => {
          const [kind] = value as Aside["kind"][];
          if (kind) panel.show({ kind });
          else panel.close();
        }}
      >
        <ConversationScope>
          <ConversationToggles />
        </ConversationScope>
        <ToggleIconButton id="toggle-panel" value="files" label="Files">
          <FolderTree />
        </ToggleIconButton>
        <span class="relative inline-flex">
          <ToggleIconButton id="toggle-changes" value="changes" label="Changes">
            <GitCompare />
          </ToggleIconButton>
          <Show when={changes() > 0}>
            <span
              aria-hidden="true"
              class="pointer-events-none absolute -top-0.5 -right-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 font-mono text-xs leading-none text-primary-foreground tabular-nums"
            >
              {changes()}
            </span>
          </Show>
        </span>
      </ToggleGroup>
    </header>
  );
}
