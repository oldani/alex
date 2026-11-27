import { CircleDashed, X } from "@lucide/solid";
import { createMemo, Match, Show, Switch, useContext } from "solid-js";
import { LayoutContext } from "@/components/layout/layout-context";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { createViewStack, ViewStack } from "@/components/ui/view-stack";
import { AppStateContext, type PanelTab } from "@/state/app-state";
import { ChangesTab } from "./changes-tab";
import { CommitView } from "./commit-view";
import { DiffView } from "./diff-view";
import { FilesTab } from "./files-tab";
import { FileView } from "./file-view";
import { createCache, PanelContext, type PanelView } from "./panel-context";

/** Files and changes for the selected project's checkout, or the conversation's project on /c/:id. */
export function SidePanel(props: { conversationId: string | undefined }) {
  const state = useContext(AppStateContext);
  const row = state.data.conversations.row(() => props.conversationId);
  const project = createMemo(() => {
    if (!props.conversationId) return state.project() ?? undefined;
    const id = row()?.projectId;
    return id
      ? state.data.projects.projects()?.find((p) => p.id === id)
      : undefined;
  });
  const usable = () => {
    const p = project();
    return p && !p.missing ? p : undefined;
  };
  return (
    <Show
      when={usable()}
      keyed
      fallback={
        <>
          <PanelHeader />
          <EmptyState
            class="flex-1"
            icon={<CircleDashed />}
            title="No project"
            description="Files and changes appear here once this conversation has a project."
          />
        </>
      }
    >
      {(p) => <ProjectPanel project={p.id} />}
    </Show>
  );
}

function PanelHeader(props: { tabs?: boolean; changes?: number }) {
  const layout = useContext(LayoutContext);
  return (
    <div class="flex h-12 shrink-0 items-center gap-1 border-b border-border px-3">
      <Show when={props.tabs}>
        <TabsList
          aria-label="Files and changes"
          class="h-full items-stretch gap-4"
        >
          <TabsTab value="files">Files</TabsTab>
          <TabsTab value="changes">
            Changes
            <Show when={props.changes}>
              <Badge tone="attention">{props.changes}</Badge>
            </Show>
          </TabsTab>
        </TabsList>
      </Show>
      <span class="flex-1" />
      <IconButton
        label="Close files and changes"
        size="sm"
        onClick={() => layout.togglePanel()}
      >
        <X />
      </IconButton>
    </div>
  );
}

function ProjectPanel(props: { project: string }) {
  const state = useContext(AppStateContext);
  const layout = useContext(LayoutContext);
  const files = state.data.checkout.files(() => ({
    project: props.project,
    watch: true,
  }));
  const stack = createViewStack<PanelView>();
  const panel = {
    get project() {
      return props.project;
    },
    files,
    stack,
    cached: createCache(),
    toast: (message: string) => state.toaster(message, { duration: 3000 }),
  };
  const changes = () => files.changes()?.length ?? 0;
  return (
    <PanelContext value={panel}>
      <ViewStack
        stack={stack}
        class="flex-1"
        root={
          <Tabs
            value={state.store.ui.tab}
            onValueChange={(value) =>
              state.setStore((s) => {
                if (value) s.ui.tab = value as PanelTab;
              })
            }
            class="flex min-h-0 flex-1 flex-col"
          >
            <PanelHeader tabs changes={changes()} />
            <TabsPanel value="files" class="flex min-h-0 flex-1 flex-col">
              <FilesTab />
            </TabsPanel>
            <TabsPanel value="changes" class="flex min-h-0 flex-1 flex-col">
              <ChangesTab />
            </TabsPanel>
          </Tabs>
        }
        onClose={() => layout.togglePanel()}
        closeLabel="Close files and changes"
      >
        {(view) => (
          <Switch>
            <Match when={view.kind === "file" && view}>
              {(v) => <FileView path={v().path} />}
            </Match>
            <Match when={view.kind === "diff" && view}>
              {(v) => (
                <DiffView
                  path={v().path}
                  {...(v().stage ? { stage: v().stage } : {})}
                  {...(v().commit ? { commit: v().commit } : {})}
                />
              )}
            </Match>
            <Match when={view.kind === "commit" && view}>
              {(v) => <CommitView hash={v().hash} short={v().short} />}
            </Match>
          </Switch>
        )}
      </ViewStack>
    </PanelContext>
  );
}
