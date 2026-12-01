import { createStore } from "solid-js";
import type { PanelView } from "./folder";
import type { Layout } from "./layout";

/** The panels that show a folder: its files, and its changes and commits. */
export type FolderKind = "files" | "changes";
/** What the right column shows: a folder's files or changes, a conversation's activity, its reviews, or an artifact. */
export type Aside =
  | { kind: FolderKind }
  /** `call`: the tool call to show; none lists them all. */
  | { kind: "activity"; call?: string }
  | { kind: "reviews" }
  /**
   * The list, or artifact `id` at `version` (the latest when absent, following new ones). `full`: the artifact over
   * the whole page instead of beside the conversation.
   */
  | { kind: "artifacts"; id?: string; version?: number; full?: true };

/** A folder panel's views over its list, for the folder they were opened in (`targetKey`). */
export type FolderStack = { folder: string; views: PanelView[] };

/** Everything the right column shows, as a history entry keeps it. */
export type PanelState = {
  /** The desktop column. A phone's drawer always starts closed. */
  open: boolean;
  aside: Aside;
  /** The folder panel used last: shown off a conversation's page, and when the column opens again. */
  folder: FolderKind;
  stacks: { files?: FolderStack; changes?: FolderStack };
};

export const isFolderKind = (kind: Aside["kind"]): kind is FolderKind =>
  kind === "files" || kind === "changes";

/**
 * What the panel shows on a different conversation's page, when no history entry says: Activity closes the column,
 * an artifact goes back to the list, and the folder panels start at their lists, since their views name the other
 * conversation's folder.
 */
export function switched(state: PanelState): PanelState {
  const { aside } = state;
  if (aside.kind === "activity")
    return {
      ...state,
      open: false,
      aside: { kind: state.folder },
      stacks: {},
    };
  return {
    ...state,
    aside: aside.kind === "artifacts" ? { kind: "artifacts" } : aside,
    stacks: {},
  };
}

/**
 * What the right column shows, and opening and closing it. A conversation's views show only on its page, once it
 * exists; elsewhere the column shows the folder panel used last. Closing the column makes that folder panel the view
 * it opens on next.
 */
export function createRightPanel(options: {
  layout: Pick<
    Layout,
    | "isPhone"
    | "panelOpen"
    | "openPanel"
    | "closePanel"
    | "closeDrawers"
    | "columnOpen"
    | "setColumnOpen"
  >;
  /** The routed conversation, and whether it's still being created. */
  route: { conversationId: () => string | undefined; starting: () => boolean };
}) {
  const { layout, route } = options;
  const [panel, setPanel] = createStore<Omit<PanelState, "open">>({
    aside: { kind: "changes" },
    folder: "changes",
    stacks: {},
  });
  const setAside = (aside: Aside) =>
    setPanel((p) => {
      p.aside = aside;
      if (isFolderKind(aside.kind)) p.folder = aside.kind;
    });
  const shownKind = (): Aside["kind"] =>
    isFolderKind(panel.aside.kind) ||
    (route.conversationId() && !route.starting())
      ? panel.aside.kind
      : panel.folder;
  const showing = (kind: Aside["kind"]) =>
    layout.panelOpen() && shownKind() === kind;
  const close = () => {
    layout.closePanel();
    setAside({ kind: panel.folder });
  };
  const show = (aside: Aside) => {
    setAside(aside);
    // Full screen on a phone covers the page instead of the drawer; on desktop it's the right column, restyled.
    if (layout.isPhone() && aside.kind === "artifacts" && aside.full)
      layout.closeDrawers();
    else layout.openPanel();
  };
  /** Folder `key`'s views in panel `kind`; another folder's views read as none. */
  const views = (kind: FolderKind, key: string): readonly PanelView[] => {
    const stack = panel.stacks[kind];
    return stack && stack.folder === key ? stack.views : [];
  };
  const setViews = (
    kind: FolderKind,
    key: string,
    next: readonly PanelView[],
  ) =>
    setPanel((p) => {
      p.stacks[kind] = { folder: key, views: [...next] };
    });
  return {
    aside: () => panel.aside,
    /** The kind of view shown: a conversation's views fall back to the last folder panel off their page. */
    shownKind,
    /** Whether the column is open on a view of this kind. */
    showing,
    /** Opens the column (the bottom drawer on phones) on `aside`. */
    show,
    /** Another form of the view shown, such as a version or an opened call, leaving the column as it is. */
    replace: setAside,
    close,
    /** An artifact over the whole page: on desktop the right column's own element, so its frame keeps its page. */
    fullScreen: () => {
      const aside = panel.aside;
      return (
        shownKind() === "artifacts" &&
        aside.kind === "artifacts" &&
        !!aside.full &&
        !!aside.id
      );
    },
    views,
    setViews,
    /** Opens `view` in folder `key` (`targetKey`), alone over its list: a file in Files, a diff or a commit in Changes. */
    reveal(key: string, view: PanelView) {
      const kind = view.kind === "file" ? "files" : "changes";
      setViews(kind, key, [view]);
      show({ kind });
    },
    /** Everything shown, as plain data; it tracks every part. */
    state: (): PanelState => ({
      open: layout.columnOpen(),
      ...(JSON.parse(JSON.stringify(panel)) as Omit<PanelState, "open">),
    }),
    /** Shows `state`, such as a history entry's. */
    restore(state: PanelState) {
      layout.setColumnOpen(state.open);
      setPanel((p) => {
        p.aside = state.aside;
        p.folder = state.folder;
        p.stacks = state.stacks;
      });
    },
  };
}

export type RightPanel = ReturnType<typeof createRightPanel>;
