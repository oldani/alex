import { createEffect, createStore } from "solid-js";
import type { PanelView } from "@/components/side-panel/panel-context";
import type { Layout } from "./layout";
import type { ReviewRequest } from "./review-form";

export type PanelTab = "files" | "changes";
/** What the right column shows: files and changes, a conversation's activity, its reviews, or an artifact. */
export type Aside =
  | { kind: "files" }
  /** `call`: the tool call to show; none lists them all. */
  | { kind: "activity"; call?: string }
  /**
   * `request`: a new review to start, filled in from `/review` in `conversation`, and only there; `at` tells two
   * apart.
   */
  | {
      kind: "reviews";
      request?: ReviewRequest & { conversation: string; at: number };
    }
  /**
   * The list, or artifact `id` at `version` (the latest when absent, following new ones). `full`: the artifact over
   * the whole page instead of beside the conversation.
   */
  | { kind: "artifacts"; id?: string; version?: number; full?: true };

/**
 * What the right column shows, and opening and closing it. A conversation's views show only on its page, once it
 * exists; elsewhere the column shows files and changes. Closing the column makes files and changes the view it opens
 * on next. Switching conversations closes Activity.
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
    tab: PanelTab;
    aside: Aside;
    /** A file or diff to open in the panel of folder `key`, like a comment where it was made. */
    reveal: { key: string; view: PanelView; at: number } | undefined;
  }>({ tab: "changes", aside: { kind: "files" }, reveal: undefined });
  const setAside = (aside: Aside) =>
    setPanel((p) => {
      p.aside = aside;
    });
  const shownKind = (): Aside["kind"] =>
    route.conversationId() && !route.starting() ? panel.aside.kind : "files";
  const showing = (kind: Aside["kind"]) =>
    layout.panelOpen() && shownKind() === kind;
  const close = () => {
    layout.closePanel();
    setAside({ kind: "files" });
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
    tab: () => panel.tab,
    setTab: (tab: PanelTab) =>
      setPanel((p) => {
        p.tab = tab;
      }),
    aside: () => panel.aside,
    /** The kind of view shown: a conversation's views fall back to files and changes off their page. */
    shownKind,
    /** Whether the column is open on a view of this kind. */
    showing,
    /** Opens the column (the bottom drawer on phones) on `aside`. */
    show,
    /** Shows `aside`, or closes the column when it already shows that kind. */
    toggle(aside: Aside) {
      if (showing(aside.kind)) close();
      else show(aside);
    },
    /** Shows files and changes on `tab`, or closes the column when that tab is what it shows. */
    toggleTab(tab: PanelTab) {
      if (showing("files") && panel.tab === tab) return close();
      setPanel((p) => {
        p.tab = tab;
      });
      show({ kind: "files" });
    },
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
    /** Opens `view` in the panel of folder `key` (`targetKey`). */
    reveal: (key: string, view: PanelView) =>
      setPanel((p) => {
        p.reveal = { key, view, at: Date.now() };
        p.aside = { kind: "files" };
      }),
    revealed: () => panel.reveal,
  };
}

export type RightPanel = ReturnType<typeof createRightPanel>;
