import { CircleDashed, X } from "@lucide/solid";
import { createMemo, Match, Show, Switch, useContext } from "solid-js";
import { LayoutContext } from "@/components/layout/layout-context";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { createViewStack, ViewStack } from "@/components/ui/view-stack";
import type { Stage } from "@plugins/files/contract";
import { targetKey, type CheckoutTarget } from "@/data/checkout";
import { AppStateContext, type PanelTab } from "@/state/app-state";
import { ConversationContext } from "@/state/conversation";
import { ChangesTab } from "./changes-tab";
import { CommitView } from "./commit-view";
import { DiffView } from "./diff-view";
import { FilesTab } from "./files-tab";
import { FileView } from "./file-view";
import { createCache, PanelContext, type PanelView } from "./panel-context";

/**
 * Files and changes. On `/` it previews the selected project's checkout; on `/c/:id` it shows the conversation's own
 * folder, which may be a worktree: never the project's checkout in its place. A conversation still starting has no
 * folder yet, so it shows none: nothing is read or written until it exists.
 */
export function SidePanel(props: {
  conversationId: string | undefined;
  starting?: boolean;
}) {
  const state = useContext(AppStateContext);
  const row = state.data.conversations.useRow(() =>
    props.starting ? undefined : props.conversationId,
  );
  /** The folder to show; `undefined` while that isn't known yet, `null` when there is none. */
  const target = createMemo((): CheckoutTarget | null | undefined => {
    const conversation = props.conversationId;
    if (conversation) {
      if (props.starting) return undefined;
      const value = row();
      if (value === undefined) return undefined;
      return value?.projectId ? { conversation, watch: true } : null;
    }
    const p = state.project();
    if (p === undefined) return undefined;
    return p && !p.missing ? { project: p.id, watch: true } : null;
  });
  return (
    <Switch>
      <Match when={target()} keyed>
        {(value) => <CheckoutPanel target={value} />}
      </Match>
      <Match when={target() === null}>
        <PanelHeader />
        <EmptyState
          class="flex-1"
          icon={<CircleDashed />}
          title="No project"
          description="Files and changes appear here once this conversation has a project."
        />
      </Match>
      <Match when={props.starting}>
        <PanelHeader />
        <EmptyState
          class="flex-1"
          icon={<CircleDashed />}
          title="Starting the conversation"
          description="Its files and changes appear here once it has started."
        />
      </Match>
      <Match when={true}>
        <PanelHeader />
      </Match>
    </Switch>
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

const REVEAL_FRESH_MS = 2000;

function CheckoutPanel(props: { target: CheckoutTarget }) {
  const state = useContext(AppStateContext);
  const conversation = useContext(ConversationContext);
  const layout = useContext(LayoutContext);
  const files = state.data.checkout.useFiles(() => props.target);
  const key = () => targetKey(props.target);
  // A reveal for this folder (a comment opened from the composer) opens over the list; a stale one doesn't.
  const stack = createViewStack<PanelView>(() => {
    const reveal = state.panel.revealed();
    return reveal &&
      reveal.key === key() &&
      Date.now() - reveal.at < REVEAL_FRESH_MS
      ? { view: reveal.view, opener: "[role=tab][aria-selected=true]" }
      : undefined;
  });
  const cached = createCache();
  const at = (...parts: unknown[]) =>
    [key(), files.revision() ?? 0, ...parts].join(":");
  const panel = {
    get key() {
      return key();
    },
    files,
    stack,
    query: {
      files: () => cached(at("files"), () => files.files()),
      read: (path: string) => cached(at("read", path), () => files.read(path)),
      diff: (input: { path: string; stage?: Stage; commit?: string }) =>
        cached(
          at("diff", input.path, input.stage ?? "", input.commit ?? ""),
          () => files.diff(input),
        ),
      // A commit never changes: no revision in its key.
      commit: (hash: string) =>
        cached(`${key()}:commit:${hash}`, () => files.commit(hash)),
    },
    toast: (message: string) => state.toaster(message, { duration: 3000 }),
    get comments() {
      return "conversation" in props.target
        ? conversation.comments
        : state.memory.previews.of(props.target.project);
    },
  };
  const changes = () => files.changes()?.length ?? 0;
  return (
    <PanelContext value={panel}>
      <ViewStack
        stack={stack}
        class="flex-1"
        root={
          <Tabs
            value={state.panel.tab()}
            onValueChange={(value) => {
              if (value) state.panel.setTab(value as PanelTab);
            }}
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
