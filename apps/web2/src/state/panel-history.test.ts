import { createMemo, createRoot, createSignal, flush } from "solid-js";
import { describe, expect, it } from "vitest";
import {
  followHistory,
  HISTORY_KEY,
  onEntry,
  readEntry,
} from "./panel-history";
import { createRightPanel, type PanelState } from "./right-panel";

/** A page: the right column over a fake layout, following the history entry at `path`. */
function page(path: string) {
  const opened = createRoot((dispose) => {
    const [open, setOpen] = createSignal(false);
    const [at, setAt] = createSignal(path);
    const phone = createMemo(() => false);
    const panel = createRightPanel({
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
        conversationId: () => /^\/c\/([^/?]+)/.exec(at())?.[1],
        starting: () => false,
      },
    });
    followHistory(panel, () => at());
    return { panel, open, go: setAt, dispose };
  });
  flush();
  return opened;
}

const shown: PanelState = {
  open: true,
  aside: { kind: "activity", call: "t1" },
  folder: "files",
  stacks: {
    files: {
      folder: "conversation:a",
      views: [{ kind: "file", path: "a.ts" }],
    },
  },
};

describe("right panel in history", () => {
  it("reads only what it can show from an entry", () => {
    expect(readEntry({ [HISTORY_KEY]: { v: 1, ...shown } })).toEqual(shown);
    expect(readEntry(null)).toBeUndefined();
    expect(readEntry({ [HISTORY_KEY]: { v: 2, ...shown } })).toBeUndefined();
    expect(
      readEntry({
        [HISTORY_KEY]: { v: 1, ...shown, aside: { kind: "terminal" } },
      }),
    ).toBeUndefined();
  });

  it("on another conversation's new page, closes Activity and starts the folder panels at their lists", () => {
    expect(onEntry(shown, undefined, true)).toEqual({
      open: false,
      aside: { kind: "files" },
      folder: "files",
      stacks: {},
    });
    expect(
      onEntry(
        { ...shown, aside: { kind: "artifacts", id: "x" } },
        undefined,
        true,
      )?.aside,
    ).toEqual({ kind: "artifacts" });
    expect(onEntry(shown, undefined, false)).toBeUndefined();
    const saved = { ...shown, aside: { kind: "reviews" as const } };
    expect(onEntry(shown, saved, true)).toBe(saved);
  });

  it("shows again after a reload what the entry showed, each folder panel with its own views", () => {
    history.replaceState(null, "");
    const before = page("/c/a");
    before.panel.show({ kind: "files" });
    before.panel.setViews("files", "conversation:a", [
      { kind: "file", path: "src/a.ts" },
    ]);
    before.panel.show({ kind: "changes" });
    before.panel.show({ kind: "files" });
    flush();
    expect(before.panel.views("files", "conversation:a")).toEqual([
      { kind: "file", path: "src/a.ts" },
    ]);
    before.panel.show({ kind: "activity", call: "t1" });
    flush();
    before.dispose();

    const after = page("/c/a");
    expect(after.open()).toBe(true);
    expect(after.panel.aside()).toEqual({ kind: "activity", call: "t1" });
    expect(after.panel.views("files", "conversation:a")).toEqual([
      { kind: "file", path: "src/a.ts" },
    ]);

    // A new page of another conversation, which no entry describes yet.
    history.pushState(null, "");
    after.go("/c/b");
    flush();
    expect(after.open()).toBe(false);
    expect(after.panel.views("files", "conversation:a")).toEqual([]);
    after.dispose();
  });
});
