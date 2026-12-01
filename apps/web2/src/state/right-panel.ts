import { createEffect, createStore } from "solid-js";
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

export const isFolderKind = (kind: Aside["kind"]): kind is FolderKind =>
  kind === "files" || kind === "changes";

/**
 * What the right column shows, and opening and closing it. A conversation's views show only on its page, once it
 * exists; elsewhere the column shows the folder panel used last. Closing the column makes that folder panel the view
 * it opens on next. Switching conversations closes Activity.
 */
export function createRightPanel(options: {
  layout: Pick<
    Layout,
    "isPhone" | "panelOpen" | "openPanel" | "closePanel" | "closeDrawers"
  >;
  /** The routed conversation, and whether it's still being created. */
  route: { conversationId: () => string | undefined; starting: () => boolean };
}) {
  const { layout, route } = options;
  const [panel, setPanel] = createStore<{
    aside: Aside;
    /** The folder panel used last: shown off a conversation's page, and when the column opens again. */
    folder: FolderKind;
    /** A file or diff to open in the panel of folder `key`, like a comment where it was made. */
    reveal: { key: string; view: PanelView; at: number } | undefined;
  }>({ aside: { kind: "changes" }, folder: "changes", reveal: undefined });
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
  // Activity belongs to the conversation it was opened in: switching closes it.
  let routed: string | undefined | null = null;
  createEffect(route.conversationId, (id) => {
    if (routed !== null && id !== routed && panel.aside.kind === "activity")
      close();
    routed = id;
  });
  const show = (aside: Aside) => {
    setAside(aside);
    // Full screen on a phone covers the page instead of the drawer; on desktop it's the right column, restyled.
    if (layout.isPhone() && aside.kind === "artifacts" && aside.full)
      layout.closeDrawers();
    else layout.openPanel();
  };
  return {
    aside: () => panel.aside,
    /** The kind of view shown: a conversation's views fall back to the last folder panel off their page. */
    shownKind,
    /** Whether the column is open on a view of this kind. */
    showing,
    /** Opens the column (the bottom drawer on phones) on `aside`. */
    show,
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
    /** Opens `view` in folder `key` (`targetKey`): a file in Files, a diff or a commit in Changes. */
    reveal: (key: string, view: PanelView) => {
      setPanel((p) => {
        p.reveal = { key, view, at: Date.now() };
      });
      show({ kind: view.kind === "file" ? "files" : "changes" });
    },
    revealed: () => panel.reveal,
  };
}

export type RightPanel = ReturnType<typeof createRightPanel>;
