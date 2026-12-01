import { CircleDashed, X } from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import { createMemo, Match, Show, Switch, untrack, useContext } from "solid-js";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/components/ui/segmented-control";
import { createViewStack, ViewStack } from "@/components/ui/view-stack";
import type { CheckoutTarget } from "@/data/checkout";
import { AppStateContext } from "@/state/app-state";
import { createFolder, type Folder, type PanelView } from "@/state/folder";
import type { FolderKind } from "@/state/right-panel";
import { ChangesList } from "./changes-list";
import { CommitView } from "./commit-view";
import { DiffView } from "./diff-view";
import { FilesList } from "./files-list";
import { FileView } from "./file-view";
import { PanelContext } from "./panel-context";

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
        {(value) => <FolderView target={value} kind={props.kind} />}
      </Match>
      <Match when={target() === null}>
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

const REVEAL_FRESH_MS = 2000;

/** One folder, held once for both panels: each keeps its own stack of views while the other is shown. */
function FolderView(props: { target: CheckoutTarget; kind: FolderKind }) {
  const state = useContext(AppStateContext);
  const folder = createFolder({
    data: state.data,
    // Keyed by its parent: a new target is a new folder.
    target: untrack(() => props.target),
    toast: (message) => state.toaster(message, { duration: 3000 }),
    comments: () =>
      "conversation" in props.target
        ? state.conversation()?.comments
        : state.memory.previews.of(props.target.project),
  });
  // A reveal for this folder (a comment opened from the composer) opens over its panel's list; a stale one doesn't.
  const revealed = (kind: FolderKind) => () => {
    const reveal = state.panel.revealed();
    return reveal &&
      reveal.key === folder.key &&
      (reveal.view.kind === "file") === (kind === "files") &&
      Date.now() - reveal.at < REVEAL_FRESH_MS
      ? { view: reveal.view, opener: "[data-checked]" }
      : undefined;
  };
  const files = createViewStack<PanelView>(revealed("files"));
  const changes = createViewStack<PanelView>(revealed("changes"));
  const count = () => folder.files.changes()?.length ?? 0;
  return (
    <Switch>
      <Match when={props.kind === "files"}>
        <FolderPanel folder={folder} stack={files}>
          <PanelHeader kind="files" changes={count()} />
          <FilesList />
        </FolderPanel>
      </Match>
      <Match when={props.kind === "changes"}>
        <FolderPanel folder={folder} stack={changes}>
          <PanelHeader kind="changes" changes={count()} />
          <ChangesList />
        </FolderPanel>
      </Match>
    </Switch>
  );
}

/** A folder panel: its list (`children`), with its stack of file, diff and commit views over it. */
function FolderPanel(props: {
  folder: Folder;
  stack: ReturnType<typeof createViewStack<PanelView>>;
  children: JSX.Element;
}) {
  const state = useContext(AppStateContext);
  return (
    <PanelContext value={{ ...props.folder, stack: props.stack }}>
      <ViewStack
        stack={props.stack}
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
