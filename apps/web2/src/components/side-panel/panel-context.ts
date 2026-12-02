import type { WorkingChange } from "@plugins/files/contract";
import { createContext } from "solid-js";
import type { ViewStackController } from "@/components/ui/view-stack";
import type { CommentStore } from "@/state/comment-store";
import type { Folder, PanelView } from "@/state/folder";

/** The folder a Files or Changes panel shows, under its fixed key, and that panel's own stack of views. */
export type Panel = Omit<Folder, "key"> & {
  key: string;
  stack: ViewStackController<PanelView>;
  toast(message: string): void;
  /** Comments on this folder's lines: the conversation's, or the previewed project's. */
  comments: () => CommentStore | undefined;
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
