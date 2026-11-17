import { useLocation } from "wouter";
import { useHistoryState } from "wouter/use-browser-location";

/**
 * The Cancel bar after a pick changed the branch: the branch to go back to (`previous`) and the one the pick made
 * current. It lives in the page's history entry, so Back and forward keep it, and carries this page load's ID:
 * `history.state` survives a reload, but the bar doesn't, and another device never sees it.
 */
export type BranchBar = {
  conversation: string;
  previous: string;
  branch: string;
};
const KEY = "alex.branched";
/** This page load: a bar written before a reload is not shown. */
const PAGE = crypto.randomUUID();
const branchId = (value: unknown) =>
  typeof value === "string" && /^[1-9][0-9]{0,15}$/.test(value);

/** This page load's bar from history state, which any older build or other page may have written. */
export function readBranchBar(state: unknown): BranchBar | null {
  const value =
    state && typeof state === "object"
      ? (state as Record<string, unknown>)[KEY]
      : undefined;
  if (!value || typeof value !== "object") return null;
  const { conversation, previous, branch, page } = value as Record<
    string,
    unknown
  >;
  return page === PAGE &&
    typeof conversation === "string" &&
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

/** History state holding `bar` for this page load. */
export const barState = (bar: BranchBar) => ({ [KEY]: { ...bar, page: PAGE } });

/**
 * The bar after a switch in `conversation` from `before` to `result.branch`. Nothing changed: the bar stays. The
 * branch left was empty and dropped: Cancel keeps going back to where the bar already pointed (none without a bar).
 * Back where the bar pointed: no bar.
 */
export function nextBar(
  bar: BranchBar | null,
  conversation: string,
  before: string | undefined,
  result: { branch: string; dropped: string | null },
): BranchBar | null {
  if (before === undefined || result.branch === before) return bar;
  const previous =
    result.dropped === before
      ? bar?.conversation === conversation && bar.branch === before
        ? bar.previous
        : undefined
      : before;
  return previous === undefined || previous === result.branch
    ? null
    : { conversation, previous, branch: result.branch };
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
        state: next ? { ...rest, ...barState(next) } : rest,
      });
    },
  };
}
