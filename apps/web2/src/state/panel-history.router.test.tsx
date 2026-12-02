import { createRouter, useLocation, useNavigate } from "@solidjs/router";
import { render } from "@solidjs/testing-library";
import type { JSX } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLayout, type Layout } from "./layout";
import { followHistory, readEntry } from "./panel-history";
import { createRightPanel, type RightPanel } from "./right-panel";

const Router = createRouter({
  routes: [{ path: "*", component: () => null }],
});

let layout!: Layout;
let panel!: RightPanel;
let navigate!: (to: string) => void;

/** The router's root, as the layout is: the right column follows the router's committed location. */
function Shell(props: { children?: JSX.Element }) {
  const location = useLocation();
  navigate = useNavigate();
  layout = createLayout();
  panel = createRightPanel({
    layout,
    route: {
      conversationId: () => /^\/c\/([^/?#]+)/.exec(location.pathname)?.[1],
      starting: () => false,
    },
  });
  followHistory(
    panel,
    () => location.pathname + location.search + location.hash,
  );
  return <>{props.children}</>;
}

const settle = async () => {
  for (let i = 0; i < 5; i++) {
    flush();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};
const traversal = () =>
  new Promise<void>((resolve) =>
    window.addEventListener("popstate", () => resolve(), { once: true }),
  );

describe("right panel in history, through the router", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([false, true])(
    "closes Activity on conversation switches (phone: %s)",
    async (phone) => {
      const matchMedia = window.matchMedia;
      vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
        ...matchMedia(query),
        matches: phone,
      }));
      history.replaceState(null, "", "/c/a");
      render(() => (
        <Router>{(props) => <Shell>{props.children}</Shell>}</Router>
      ));
      await settle();
      expect(layout.isPhone()).toBe(phone);
      panel.show({ kind: "activity", call: "t1" });
      await settle();
      expect(panel.showing("activity")).toBe(true);

      // A hash-only move is a new entry that keeps the view.
      navigate("/c/a#note");
      await settle();
      expect(location.hash).toBe("#note");
      expect(readEntry(history.state)?.aside).toEqual({
        kind: "activity",
        call: "t1",
      });

      // Switching conversations closes Activity, even on Back to an entry that saved it.
      navigate("/c/b");
      await settle();
      expect(layout.panelOpen()).toBe(false);
      const back = traversal();
      history.back();
      await back;
      await settle();
      expect(location.pathname).toBe("/c/a");
      expect(layout.panelOpen()).toBe(false);
      expect(panel.aside()).toEqual({ kind: "changes" });

      // Two entries of one URL still keep their own views.
      panel.show({ kind: "activity", call: "t1" });
      await settle();
      history.pushState(null, "", location.href);
      panel.show({ kind: "reviews" });
      await settle();
      const again = traversal();
      history.back();
      await again;
      await settle();
      expect(panel.aside()).toEqual({ kind: "activity", call: "t1" });
    },
  );
});
