import { createRouter, useLocation, useNavigate } from "@solidjs/router";
import { render } from "@solidjs/testing-library";
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { followHistory, readEntry } from "./panel-history";
import { createRightPanel, type RightPanel } from "./right-panel";

const Router = createRouter({
  routes: [{ path: "*", component: () => null }],
});

let panel!: RightPanel;
let navigate!: (to: string) => void;

/** The router's root, as the layout is: the right column follows the router's committed location. */
function Shell(props: { children?: JSX.Element }) {
  const location = useLocation();
  navigate = useNavigate();
  const [open, setOpen] = createSignal(false);
  const phone = createMemo(() => false);
  panel = createRightPanel({
    layout: {
      isPhone: phone,
      panelOpen: open,
      openPanel: () => setOpen(true),
      closePanel: () => setOpen(false),
      closeDrawers: () => setOpen(false),
      columnOpen: open,
      setColumnOpen: setOpen,
    },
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
  it("keeps each entry's view: hash-only moves, Back to another conversation, and entries of one URL", async () => {
    history.replaceState(null, "", "/c/a");
    render(() => <Router>{(props) => <Shell>{props.children}</Shell>}</Router>);
    await settle();
    panel.show({ kind: "activity", call: "t1" });
    await settle();

    // A hash-only move is a new entry that keeps the view.
    navigate("/c/a#note");
    await settle();
    expect(location.hash).toBe("#note");
    expect(readEntry(history.state)?.aside).toEqual({
      kind: "activity",
      call: "t1",
    });

    // Another conversation's new page closes Activity; Back shows it again.
    navigate("/c/b");
    await settle();
    expect(panel.aside().kind).not.toBe("activity");
    const back = traversal();
    history.back();
    await back;
    await settle();
    expect(panel.aside()).toEqual({ kind: "activity", call: "t1" });

    // Two entries of one URL: each keeps its own view.
    history.pushState(null, "", location.href);
    panel.show({ kind: "reviews" });
    await settle();
    const again = traversal();
    history.back();
    await again;
    await settle();
    expect(panel.aside()).toEqual({ kind: "activity", call: "t1" });
  });
});
