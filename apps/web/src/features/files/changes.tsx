import { type ReactNode, useEffect, useState } from "react";
import type { Change } from "@plugins/files/contract";
import { ScanSearch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useFolderFiles, useQuery } from "./use-folder-files";
import { usePanel } from "@/lib/panel";
import { PathTree } from "./path-tree";
import { openReview } from "@/features/reviews/review-store";
const PAGE = 50;
/** Skeleton rows, shown only when an answer takes long enough to notice: a fast one never flashes. */
export function LoadingFiles() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), 250);
    return () => clearTimeout(timer);
  }, []);
  if (!shown) return null;
  return (
    <div
      role="status"
      aria-label="Loading files"
      className="flex flex-col gap-3 p-4"
    >
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-11 w-3/4" />
    </div>
  );
}
export function Failed({ error, retry }: { error: string; retry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 p-4">
      <p>{error}</p>
      <Button variant="outline" onClick={retry}>
        Try again
      </Button>
    </div>
  );
}
/** A refresh failed: the content below is the last answer. */
export function Stale({ error, retry }: { error: string; retry: () => void }) {
  return (
    <div
      role="alert"
      className="flex items-center gap-2 border-b bg-muted/50 px-4 py-1.5 text-xs"
    >
      <span className="min-w-0 flex-1 truncate" title={error}>
        Couldn't refresh: {error}
      </span>
      <Button variant="ghost" size="sm" className="min-h-9" onClick={retry}>
        Try again
      </Button>
    </div>
  );
}
/** A panel action failed; the owner dismisses it. */
export function ActionError({
  error,
  dismiss,
}: {
  error: string;
  dismiss: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex items-center gap-2 border-b bg-muted/50 px-4 py-1.5 text-xs"
    >
      <span className="min-w-0 flex-1 truncate" title={error}>
        {error}
      </span>
      <Button variant="ghost" size="sm" className="min-h-9" onClick={dismiss}>
        Dismiss
      </Button>
    </div>
  );
}
/** An error's message, for `ActionError`. */
export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
export function Note({ children }: { children: string }) {
  return <p className="px-4 py-3 text-sm text-muted-foreground">{children}</p>;
}
/** Changed files as a tree with git marks; a tap prefetches the diff and opens it. */
export function ChangeTree({
  changes,
  commit,
  memory,
}: {
  changes: readonly Change[];
  commit?: string;
  memory: string;
}) {
  const data = useFolderFiles();
  const { open } = usePanel();
  return (
    <PathTree
      paths={changes.map((c) => c.path)}
      changes={changes}
      memory={memory}
      fit
      onOpen={(path) => {
        data.prefetch(data.queries.diff(path, commit));
        open(
          commit
            ? { view: "commit", hash: commit, path }
            : { view: "changes", path },
        );
      }}
    />
  );
}
/** Opens the review dialog with a target filled in; a conversation's panel only. */
export function ReviewButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="pointer-coarse:min-h-11"
      aria-label={label}
      onClick={onClick}
    >
      <ScanSearch data-icon="inline-start" />
      {children}
    </Button>
  );
}
function Heading({ children }: { children: ReactNode }) {
  return (
    <h3 className="px-4 pt-4 pb-1 text-sm font-medium text-muted-foreground">
      {children}
    </h3>
  );
}
const ago = (time: number) => {
  const minutes = Math.round((Date.now() - time) / 60000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h`;
  if (minutes < 60 * 24 * 30) return `${Math.round(minutes / 60 / 24)}d`;
  return new Date(time).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "2-digit",
  });
};
/** How many pages of commits are shown, by conversation, kept while the page lives. */
const commitPages = new Map<string, number>();
/** One page of the branch's commits; the last one offers the next. */
function CommitPage({
  skip,
  last,
  more,
}: {
  skip: number;
  last: boolean;
  more: () => void;
}) {
  const data = useFolderFiles();
  const { open } = usePanel();
  const { value, error, retry } = useQuery(data.queries.log(skip, PAGE));
  if (!value)
    return error ? <Failed error={error} retry={retry} /> : <LoadingFiles />;
  if (!skip && !value.commits.length) return <Note>No commits.</Note>;
  return (
    <>
      {error && <Stale error={error} retry={retry} />}
      <ul>
        {value.commits.map((c) => (
          <li key={c.hash}>
            <button
              type="button"
              onClick={() => {
                data.prefetch(data.queries.commit(c.hash));
                open({ view: "commit", hash: c.hash });
              }}
              className="flex min-h-11 w-full flex-col justify-center px-4 py-1.5 text-start hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
            >
              <span className="w-full truncate text-base">{c.subject}</span>
              <span className="w-full truncate text-xs text-muted-foreground">
                <span className="font-mono">{c.short}</span> · {c.author} ·{" "}
                <time dateTime={new Date(c.time).toISOString()}>
                  {ago(c.time)}
                </time>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {last && value.more && (
        <Button variant="ghost" className="m-2 min-h-11" onClick={more}>
          Load more
        </Button>
      )}
    </>
  );
}
/** The branch's commits in fixed pages; each page refreshes on its own. */
function Commits() {
  const data = useFolderFiles();
  const memory = data.key ?? "";
  const [pages, setPages] = useState(() => commitPages.get(memory) ?? 1);
  const more = () => {
    commitPages.set(memory, pages + 1);
    setPages(pages + 1);
  };
  return Array.from({ length: pages }, (_, page) => (
    <CommitPage
      // biome-ignore lint/suspicious/noArrayIndexKey: a page is its index.
      key={page}
      skip={page * PAGE}
      last={page === pages - 1}
      more={more}
    />
  ));
}
/** Uncommitted changes against HEAD, then the branch's commits. */
export function ChangesView() {
  const data = useFolderFiles();
  if (!data.repo) return <Note>Not a git repository.</Note>;
  const { repo, changes } = data;
  const parent = data.conversation;
  return (
    <div className="h-full overflow-y-auto overscroll-contain pb-4">
      <p className="truncate px-4 pt-3 font-mono text-xs text-muted-foreground">
        {repo.branch ?? "detached"}
        {repo.head ? ` · ${repo.head.slice(0, 7)}` : ""}
      </p>
      <div className="flex items-end justify-between gap-2 pe-2">
        <Heading>Uncommitted ({changes.length})</Heading>
        {parent && changes.length > 0 && (
          <ReviewButton
            label="Review uncommitted changes"
            onClick={() =>
              openReview({
                parent,
                target: { kind: "uncommitted" },
              })
            }
          >
            Review…
          </ReviewButton>
        )}
      </div>
      {changes.length ? (
        <ChangeTree changes={changes} memory={`${data.key}:changes`} />
      ) : (
        <Note>No uncommitted changes.</Note>
      )}
      {data.truncated && <Note>Showing the first 1,000 changes.</Note>}
      <Heading>Commits</Heading>
      <Commits />
    </div>
  );
}
