import type { ReactNode } from "react";
import type { Stage, WorkingChange } from "@plugins/files/contract";
import { cn } from "cn";
import { usePanel } from "@/lib/panel";
import { useFolderFiles } from "./use-folder-files";

/** VS Code's status letters, with their colors. */
const MARKS: Record<
  "added" | "modified" | "deleted" | "untracked" | "conflicted",
  { letter: string; label: string; className: string }
> = {
  added: {
    letter: "A",
    label: "Added",
    className: "text-green-600 dark:text-green-400",
  },
  modified: {
    letter: "M",
    label: "Modified",
    className: "text-amber-600 dark:text-amber-400",
  },
  deleted: {
    letter: "D",
    label: "Deleted",
    className: "text-red-600 dark:text-red-400",
  },
  untracked: {
    letter: "U",
    label: "Untracked",
    className: "text-green-600 dark:text-green-400",
  },
  conflicted: {
    letter: "C",
    label: "Conflicted",
    className: "text-red-600 dark:text-red-400",
  },
};
/** The mark a row shows: its part in this list. */
const markOf = (change: WorkingChange, stage: Stage) =>
  change.status === "conflicted"
    ? "conflicted"
    : stage === "staged"
      ? (change.staged ?? change.status)
      : (change.unstaged ?? change.status);

/**
 * One list of uncommitted changes, flat like VS Code's Source Control list: name, folder, status letter, and the
 * row's actions, shown on hover or focus (always on touch). A tap opens the file's diff for this list's part.
 */
export function ChangeList({
  changes,
  stage,
  actions,
}: {
  changes: readonly WorkingChange[];
  stage: Stage;
  actions: (change: WorkingChange) => ReactNode;
}) {
  const data = useFolderFiles();
  const { open } = usePanel();
  return (
    <ul aria-label={stage === "staged" ? "Staged changes" : "Changes"}>
      {changes.map((change) => {
        const slash = change.path.lastIndexOf("/");
        const name = change.path.slice(slash + 1);
        const folder = slash > 0 ? change.path.slice(0, slash) : "";
        const mark = MARKS[markOf(change, stage)];
        return (
          <li
            key={change.path}
            className="group flex min-h-8 items-center gap-1 pe-2 hover:bg-muted focus-within:bg-muted pointer-coarse:min-h-11"
          >
            <button
              type="button"
              title={change.path}
              className="flex min-w-0 flex-1 items-baseline gap-2 self-stretch py-1 ps-4 text-start focus-visible:outline-none"
              onClick={() => {
                data.prefetch(data.queries.diff(change.path, undefined, stage));
                open({ view: "changes", path: change.path, stage });
              }}
            >
              <span
                className={cn(
                  "shrink-0 truncate text-sm",
                  change.status === "deleted" && "line-through",
                )}
              >
                {name}
              </span>
              {folder && (
                <span
                  className="min-w-0 truncate text-xs text-muted-foreground"
                  dir="rtl"
                >
                  <bdi>{folder}</bdi>
                </span>
              )}
            </button>
            <span className="flex shrink-0 items-center opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100">
              {actions(change)}
            </span>
            <span
              className={cn(
                "w-4 shrink-0 text-center font-mono text-xs font-semibold",
                mark.className,
              )}
              title={mark.label}
            >
              <span aria-hidden>{mark.letter}</span>
              <span className="sr-only">{mark.label}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
