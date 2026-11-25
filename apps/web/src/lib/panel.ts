import type { Stage } from "@plugins/files/contract";
import { useLocation, useSearch } from "wouter";
import { useHistoryState } from "wouter/use-browser-location";

/**
 * What the side panel shows: the files panel's views, or the artifacts panel's. It lives in the history entry, not
 * the URL: the address stays the conversation's, Back and forward step through panel views, and a reload restores
 * the entry's view.
 */
export type Panel =
  | { view: "files"; path?: string }
  | { view: "changes"; path?: string; stage?: Stage }
  | { view: "commit"; hash: string; path?: string }
  | { view: "artifacts" }
  /** No `version`: the latest. `full`: over the chat and the sidebar. */
  | { view: "artifact"; id: string; version?: number; full?: true };
/** The files panel's views. */
export type FilesView = Extract<
  Panel,
  { view: "files" | "changes" | "commit" }
>;
export const isFilesView = (panel: Panel): panel is FilesView =>
  panel.view === "files" || panel.view === "changes" || panel.view === "commit";
/** `from`: the view this entry was pushed from (`null`: no panel), so going back to it pops instead of pushing. */
type Entry = { panel: Panel | null; from?: Panel | null };
const KEY = "alex.panel";

const text = (value: unknown, max = 4096) =>
  typeof value === "string" && value.length > 0 && value.length <= max;
/** A panel from history state, which any older build or other page may have written. */
export function readPanel(value: unknown): Panel | null {
  if (!value || typeof value !== "object") return null;
  const { view, path, hash, id, version, full, stage } = value as Record<
    string,
    unknown
  >;
  if (view === "artifacts") return { view };
  if (view === "artifact") {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(id))
      return null;
    if (
      version !== undefined &&
      !(
        typeof version === "number" &&
        Number.isSafeInteger(version) &&
        version > 0
      )
    )
      return null;
    return {
      view,
      id,
      ...(version === undefined ? {} : { version: version as number }),
      ...(full === true ? { full } : {}),
    };
  }
  if (path !== undefined && !text(path)) return null;
  const at = path === undefined ? {} : { path: path as string };
  if (view === "files") return { view, ...at };
  if (view === "changes")
    return {
      view,
      ...at,
      ...(stage === "staged" || stage === "unstaged" ? { stage } : {}),
    };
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

/**
 * One level up: a file to its list, a commit's file to the commit, a commit to Changes, full screen to the panel, an
 * artifact to the artifact list, a list to no panel.
 */
export function parentOf(panel: Panel): Panel | null {
  if (panel.view === "artifacts") return null;
  if (panel.view === "artifact") {
    const { full: _full, ...beside } = panel;
    return panel.full ? beside : { view: "artifacts" };
  }
  if (panel.view === "commit")
    return panel.path
      ? { view: "commit", hash: panel.hash }
      : { view: "changes" };
  return panel.path ? { view: panel.view } : null;
}

export function usePanel() {
  const [location, navigate] = useLocation();
  const search = useSearch();
  const address = search ? `${location}?${search}` : location;
  const entry = readEntry(useHistoryState());
  const { panel } = entry;
  /** `next` in place of this entry's view; `from` says where Back from it goes. */
  function swap(next: Panel | null, from?: Panel | null) {
    // The entry's other state (the branch bar) stays.
    const { [KEY]: _panel, ...rest } =
      history.state && typeof history.state === "object"
        ? (history.state as Record<string, unknown>)
        : {};
    navigate(address, {
      replace: true,
      state: next
        ? {
            ...rest,
            [KEY]: { panel: next, ...(from === undefined ? {} : { from }) },
          }
        : rest,
    });
  }
  return {
    panel,
    /** A step: Back returns here. */
    open(next: Panel) {
      if (same(next, panel)) return;
      navigate(address, { state: { [KEY]: { panel: next, from: panel } } });
    },
    /** Goes to `next` without a step: back to where this entry came from, else in place. */
    leave(next: Panel | null) {
      if (entry.from !== undefined && same(entry.from, next)) history.back();
      else swap(next);
    },
    /** Another form of this entry's view (another version), without a step. */
    replace(next: Panel) {
      if (!same(next, panel)) swap(next, entry.from);
    },
  };
}
