import { useLocation } from "wouter";
import { useHistoryState } from "wouter/use-browser-location";

/**
 * The Cancel bar after a pick changed the branch: the branch it left (`previous`) and the one it made current. It
 * lives only in the page's history entry, so a reload or another device shows no bar.
 */
export type BranchBar = {
  conversation: string;
  previous: string;
  branch: string;
};
const KEY = "alex.branched";
const branchId = (value: unknown) =>
  typeof value === "string" && /^[1-9][0-9]{0,15}$/.test(value);

/** The bar from history state, which any older build or other page may have written. */
export function readBranchBar(state: unknown): BranchBar | null {
  const value =
    state && typeof state === "object"
      ? (state as Record<string, unknown>)[KEY]
      : undefined;
  if (!value || typeof value !== "object") return null;
  const { conversation, previous, branch } = value as Record<string, unknown>;
  return typeof conversation === "string" &&
    conversation.length > 0 &&
    conversation.length <= 200 &&
    branchId(previous) &&
    branchId(branch)
    ? {
        conversation,
        previous: previous as string,
        branch: branch as string,
      }
    : null;
}

export function useBranchBar() {
  const [location, navigate] = useLocation();
  const bar = readBranchBar(useHistoryState());
  return {
    bar,
    /** Replaces the bar in this history entry, keeping the entry's other state (the files panel). */
    set(next: BranchBar | null) {
      const state: unknown = history.state;
      const rest =
        state && typeof state === "object"
          ? { ...(state as Record<string, unknown>) }
          : {};
      delete rest[KEY];
      navigate(location, {
        replace: true,
        state: next ? { ...rest, [KEY]: next } : rest,
      });
    },
  };
}
