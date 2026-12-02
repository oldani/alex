import { CircleDashed, X } from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import { createMemo, Match, Show, Switch, useContext } from "solid-js";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/components/ui/segmented-control";
import { createViewStack, ViewStack } from "@/components/ui/view-stack";
import { AppStateContext } from "@/state/app-state";
import type { Folder, PanelView } from "@/state/folder";
import type { FolderKind } from "@/state/right-panel";
import { ChangesList } from "./changes-list";
import { CommitView } from "./commit-view";
import { DiffView } from "./diff-view";
import { FilesList } from "./files-list";
import { FileView } from "./file-view";
import { PanelContext, type Panel } from "./panel-context";

/**
 * The Files and Changes panels. On `/` they show the selected project's checkout; on `/c/:id` the conversation's own
 * folder, which may be a worktree: never the project's checkout in its place. A conversation still starting has no
 * folder yet, so they show none: nothing is read or written until it exists.
 */
export function FolderPanels(props: {
  kind: FolderKind;
  conversationId: string | undefined;
  starting?: boolean;
}) {
  const state = useContext(AppStateContext);
  /**
   * The folder to show, held by its owner (the conversation's state, or the project choice); `undefined` while that
   * isn't known yet, `null` when there is none.
   */
  const folder = createMemo((): Folder | null | undefined => {
    if (props.conversationId) {
      if (props.starting) return undefined;
      const conversation = state.conversation();
      const row = conversation?.row();
      if (!conversation || row === undefined) return undefined;
      return row?.projectId ? conversation.folder : null;
    }
    const p = state.project();
    if (p === undefined) return undefined;
    return p && !p.missing ? state.folder : null;
  });
  /** It, under its key: the panels are made anew only for another folder or target, never for a new row. */
  const shown = createMemo(() => {
    const value = folder();
    if (!value) return value;
    const key = value.key();
    return key ? { folder: value, key } : undefined;
  });
  return (
    <Switch>
      <Match when={shown()} keyed>
        {(value) => (
          <FolderView
            folder={value.folder}
            folderKey={value.key}
            kind={props.kind}
          />
        )}
      </Match>
      <Match when={shown() === null}>
        <PanelHeader kind={props.kind} />
        <EmptyState
          class="flex-1"
          icon={<CircleDashed />}
          title="No project"
          description="Files and changes appear here once this conversation has a project."
        />
      </Match>
      <Match when={props.starting}>
        <PanelHeader kind={props.kind} />
        <EmptyState
          class="flex-1"
          icon={<CircleDashed />}
          title="Starting the conversation"
          description="Its files and changes appear here once it has started."
        />
      </Match>
      <Match when={true}>
        <PanelHeader kind={props.kind} />
      </Match>
    </Switch>
  );
}

/** Files | Changes, which switches between the two panels, and Close. */
function PanelHeader(props: { kind: FolderKind; changes?: number }) {
  const state = useContext(AppStateContext);
  return (
    <div class="flex h-12 shrink-0 items-center gap-1 border-b border-border px-3">
      <SegmentedControl
        aria-label="Files and changes"
        value={props.kind}
        onValueChange={(value) => {
          if (value) state.panel.show({ kind: value as FolderKind });
        }}
      >
        <SegmentedControlItem value="files">Files</SegmentedControlItem>
        <SegmentedControlItem value="changes" class="flex items-center gap-1.5">
          Changes
          <Show when={props.changes}>
            <Badge tone="attention">{props.changes}</Badge>
          </Show>
        </SegmentedControlItem>
      </SegmentedControl>
      <span class="flex-1" />
      <IconButton
        label="Close files and changes"
        size="sm"
        onClick={() => state.panel.close()}
      >
        <X />
      </IconButton>
    </div>
  );
}

type PanelStack = ReturnType<typeof createViewStack<PanelView>>;

/**
 * One folder, shown by both panels and watched while either does. Each panel's stack of views lives in the right
 * column's state, by folder: it stays while the other panel shows, and a reload or Back shows it again.
 */
function FolderView(props: {
  folder: Folder;
  /** The folder's key while this view lives: its parent makes a new one for another folder. */
  folderKey: string;
  kind: FolderKind;
}) {
  const state = useContext(AppStateContext);
  state.data.checkout.useWatch(() => props.folder.target());
  const panel = (stack: PanelStack): Panel & { stack: PanelStack } => ({
    ...props.folder,
    key: props.folderKey,
    stack,
    toast: (message) => state.toaster(message, { duration: 3000 }),
    comments: () => {
      const target = props.folder.target();
      if (!target) return undefined;
      return "conversation" in target
        ? state.conversation()?.comments
        : state.memory.previews.of(target.project);
    },
  });
  const stackOf = (kind: FolderKind) =>
    createViewStack<PanelView>({
      views: {
        get: () => state.panel.views(kind, props.folderKey),
        set: (views) => state.panel.setViews(kind, props.folderKey, views),
      },
      // A view this page didn't open from the list (a reload, a comment opened from the composer) goes back to the
      // switch between the panels.
      opener: () => "[data-checked]",
    });
  const files = stackOf("files");
  const changes = stackOf("changes");
  const count = () => props.folder.files.changes()?.length ?? 0;
  return (
    <Switch>
      <Match when={props.kind === "files"}>
        <FolderPanel panel={panel(files)}>
          <PanelHeader kind="files" changes={count()} />
          <FilesList />
        </FolderPanel>
      </Match>
      <Match when={props.kind === "changes"}>
        <FolderPanel panel={panel(changes)}>
          <PanelHeader kind="changes" changes={count()} />
          <ChangesList />
        </FolderPanel>
      </Match>
    </Switch>
  );
}

/** A folder panel: its list (`children`), with its stack of file, diff and commit views over it. */
function FolderPanel(props: {
  panel: Panel & { stack: PanelStack };
  children: JSX.Element;
}) {
  const state = useContext(AppStateContext);
  return (
    <PanelContext value={props.panel}>
      <ViewStack
        stack={props.panel.stack}
        class="flex-1"
        root={<div class="flex min-h-0 flex-1 flex-col">{props.children}</div>}
        onClose={() => state.panel.close()}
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
