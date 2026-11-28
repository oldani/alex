import type {
  CommitDetail,
  FileDiff,
  Side,
  Stage,
  WorkingChange,
} from "@plugins/files/contract";
import type { TargetInput } from "@plugins/reviews/contract";
import { createContext } from "solid-js";
import type { CommentStore } from "@/state/comment-store";
import type { ViewStackController } from "@/components/ui/view-stack";
import type { CheckoutFiles } from "@/data/checkout";

export type PanelView =
  | { kind: "file"; path: string }
  | { kind: "diff"; path: string; stage?: Stage; commit?: string }
  | { kind: "commit"; hash: string; short: string };

export type Panel = {
  /** The checkout's key, as `targetKey` writes it: the cache and the tree's open folders are kept by it. */
  key: string;
  files: CheckoutFiles;
  stack: ViewStackController<PanelView>;
  /**
   * Reads keyed by `[project, revision, query]`, kept in a small LRU so revisits answer at once. Called in a memo, they
   * track the revision: a refresh reads again.
   */
  query: {
    files(): Promise<{ paths: string[]; truncated: boolean }>;
    read(path: string): Promise<Side>;
    diff(input: {
      path: string;
      stage?: Stage;
      commit?: string;
    }): Promise<FileDiff>;
    commit(hash: string): Promise<CommitDetail>;
  };
  toast(message: string): void;
  /** Comments on this folder's lines: the conversation's, or the previewed project's. */
  comments?: CommentStore | undefined;
  /** Starts a review of this folder in the right column; absent where none can start (a preview, a review). */
  review?: ((target: TargetInput) => void) | undefined;
};

export const PanelContext = createContext<Panel>();

export type ChangeStage = "staged" | "unstaged";

/** The letter for a change's part: M, A, U, D or C. */
export function statusLetter(kind: WorkingChange["status"] | null) {
  switch (kind) {
    case "modified":
      return "M";
    case "added":
      return "A";
    case "untracked":
      return "U";
    case "deleted":
      return "D";
    case "conflicted":
      return "C";
    default:
      return "";
  }
}

export const statusColor = (letter: string) =>
  ({
    M: "text-modified",
    A: "text-added",
    U: "text-added",
    D: "text-removed",
    C: "text-destructive",
  })[letter] ?? "text-muted-foreground";

export const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
export const folderOf = (path: string) =>
  path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";

/** A small LRU of promises, per panel. */
export function createCache(limit = 32) {
  const entries = new Map<string, Promise<unknown>>();
  return <T>(key: string, load: () => Promise<T>): Promise<T> => {
    const hit = entries.get(key);
    if (hit) {
      entries.delete(key);
      entries.set(key, hit);
      return hit as Promise<T>;
    }
    const value = load();
    entries.set(key, value);
    value.catch(() => entries.delete(key));
    while (entries.size > limit) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) break;
      entries.delete(oldest);
    }
    return value;
  };
}
