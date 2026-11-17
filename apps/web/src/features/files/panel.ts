import { useLocation } from "wouter";
import { useHistoryState } from "wouter/use-browser-location";

/**
 * Where the files panel is. It lives in the history entry, not the URL: the address stays the conversation's, Back
 * and forward step through panel views, and a reload restores the entry's view.
 */
export type Panel =
  | { view: "files"; path?: string }
  | { view: "changes"; path?: string }
  | { view: "commit"; hash: string; path?: string };
/** `from`: the view this entry was pushed from (`null`: no panel), so going back to it pops instead of pushing. */
type Entry = { panel: Panel | null; from?: Panel | null };
const KEY = "alex.panel";

const text = (value: unknown, max = 4096) =>
  typeof value === "string" && value.length > 0 && value.length <= max;
/** A panel from history state, which any older build or other page may have written. */
export function readPanel(value: unknown): Panel | null {
  if (!value || typeof value !== "object") return null;
  const { view, path, hash } = value as Record<string, unknown>;
  if (path !== undefined && !text(path)) return null;
  const at = path === undefined ? {} : { path: path as string };
  if (view === "files" || view === "changes") return { view, ...at };
  if (
    view === "commit" &&
    typeof hash === "string" &&
    /^[0-9a-f]{7,64}$/.test(hash)
  )
    return { view, hash, ...at };
  return null;
}
function readEntry(state: unknown): Entry {
  const entry =
    state && typeof state === "object"
      ? (state as Record<string, unknown>)[KEY]
      : undefined;
  if (!entry || typeof entry !== "object") return { panel: null };
  const { panel, from } = entry as Record<string, unknown>;
  return {
    panel: readPanel(panel),
    ...(from === undefined ? {} : { from: readPanel(from) }),
  };
}
const same = (a: Panel | null, b: Panel | null) =>
  JSON.stringify(a) === JSON.stringify(b);

/** One level up: a file to its list, a commit's file to the commit, a commit to Changes, a list to no panel. */
export function parentOf(panel: Panel): Panel | null {
  if (panel.view === "commit")
    return panel.path
      ? { view: "commit", hash: panel.hash }
      : { view: "changes" };
  return panel.path ? { view: panel.view } : null;
}

export function usePanel() {
  const [location, navigate] = useLocation();
  const entry = readEntry(useHistoryState());
  const { panel } = entry;
  return {
    panel,
    /** A step: Back returns here. */
    open(next: Panel) {
      if (same(next, panel)) return;
      navigate(location, { state: { [KEY]: { panel: next, from: panel } } });
    },
    /** Goes to `next` without a step: back to where this entry came from, else in place. */
    leave(next: Panel | null) {
      if (entry.from !== undefined && same(entry.from, next)) history.back();
      else {
        // The entry's other state (the branch bar) stays.
        const { [KEY]: _panel, ...rest } =
          history.state && typeof history.state === "object"
            ? (history.state as Record<string, unknown>)
            : {};
        navigate(location, {
          replace: true,
          state: next ? { ...rest, [KEY]: { panel: next } } : rest,
        });
      }
    },
  };
}
