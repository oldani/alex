import { type ReactNode, useEffect, useState } from "react";
import type { Change } from "@plugins/files/contract";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useConversationFiles, useQuery } from "./use-conversation-files";
import { type Panel, usePanel } from "./panel";
import { PathTree } from "./path-tree";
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
  const data = useConversationFiles();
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
function Heading({ children }: { children: ReactNode }) {
  return (
    <h3 className="px-4 pt-4 pb-1 text-xs font-medium text-muted-foreground">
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
/** How many commits are shown, by conversation, kept while the page lives. */
const shownCommits = new Map<string, number>();
/** The branch's commits, a page at a time; a refresh reloads as many as are shown. */
function Commits() {
  const data = useConversationFiles();
  const { open } = usePanel();
  const memory = data.id ?? "";
  const [shown, setShownState] = useState(
    () => shownCommits.get(memory) ?? PAGE,
  );
  const setShown = (n: number) => {
    shownCommits.set(memory, n);
    setShownState(n);
  };
  const { value, error, retry } = useQuery(data.queries.log(shown));
  // While a larger page loads, the smaller one stays.
  const [last, setLast] = useState(value);
  useEffect(() => {
    if (value) setLast(value);
  }, [value]);
  const result = value ?? last;
  if (error && !result) return <Failed error={error} retry={retry} />;
  if (!result) return <LoadingFiles />;
  if (!result.commits.length) return <Note>No commits.</Note>;
  const show = (next: Panel & { view: "commit" }) => {
    data.prefetch(data.queries.commit(next.hash));
    open(next);
  };
  return (
    <>
      <ul>
        {result.commits.map((c) => (
          <li key={c.hash}>
            <button
              type="button"
              onClick={() => show({ view: "commit", hash: c.hash })}
              className="flex min-h-11 w-full flex-col justify-center px-4 py-1.5 text-start hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
            >
              <span className="w-full truncate text-sm">{c.subject}</span>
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
      {result.more && (
        <Button
          variant="ghost"
          className="m-2 min-h-11"
          onClick={() => setShown(shown + PAGE)}
        >
          Load more
        </Button>
      )}
    </>
  );
}
/** Uncommitted changes against HEAD, then the branch's commits. */
export function ChangesView() {
  const data = useConversationFiles();
  if (!data.repo) return <Note>Not a git repository.</Note>;
  const { repo, changes } = data;
  return (
    <div className="h-full overflow-y-auto overscroll-contain pb-4">
      <p className="truncate px-4 pt-3 font-mono text-xs text-muted-foreground">
        {repo.branch ?? "detached"}
        {repo.head ? ` · ${repo.head.slice(0, 7)}` : ""}
      </p>
      <Heading>Uncommitted ({changes.length})</Heading>
      {changes.length ? (
        <ChangeTree changes={changes} memory={`${data.id}:changes`} />
      ) : (
        <Note>No uncommitted changes.</Note>
      )}
      {data.truncated && <Note>Showing the first 1,000 changes.</Note>}
      <Heading>Commits</Heading>
      <Commits />
    </div>
  );
}
