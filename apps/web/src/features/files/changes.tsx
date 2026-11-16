import { type ReactNode, useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import type { Change, CommitSummary } from "@plugins/files/contract";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/api";
import { cn } from "cn";
import type { ConversationFilesState } from "./use-conversation-files";
import { changesPath, commitPath } from "./routes";
const PAGE = 50;
export function LoadingFiles() {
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
const LETTERS: Record<Change["status"], { letter: string; color: string }> = {
  added: { letter: "A", color: "text-emerald-600 dark:text-emerald-400" },
  untracked: { letter: "U", color: "text-emerald-600 dark:text-emerald-400" },
  modified: { letter: "M", color: "text-amber-600 dark:text-amber-400" },
  deleted: { letter: "D", color: "text-red-600 dark:text-red-400" },
  conflicted: { letter: "!", color: "text-red-600 dark:text-red-400" },
};
/** One changed file: its status letter, its name, and its folder. */
export function ChangeRow({ change, href }: { change: Change; href: string }) {
  const segments = change.path.split("/");
  const { letter, color } = LETTERS[change.status];
  return (
    <Link
      href={href}
      title={`${change.path} (${change.status})`}
      className="flex min-h-11 items-center gap-3 px-4 py-1.5 hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
    >
      <span
        className={cn(
          "w-3 shrink-0 text-center font-mono text-xs font-semibold",
          color,
        )}
        aria-hidden
      >
        {letter}
      </span>
      <span className="sr-only">{change.status}</span>
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block truncate text-sm",
            change.status === "deleted" && "line-through",
          )}
        >
          {segments.at(-1)}
        </span>
        {segments.length > 1 && (
          <span className="block truncate text-xs text-muted-foreground">
            {segments.slice(0, -1).join("/")}
          </span>
        )}
      </span>
    </Link>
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
/** The branch's commits, a page at a time; a refresh reloads as many as are shown. */
function Commits({ data, id }: { data: ConversationFilesState; id: string }) {
  const { log, revision } = data;
  const [shown, setShown] = useState(PAGE);
  const [result, setResult] = useState<{
    commits: CommitSummary[];
    more: boolean;
  }>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    void revision;
    void attempt;
    setError("");
    log(0, shown).then(
      (value) => {
        if (current) setResult(value);
      },
      (e) => {
        if (current) setError(errorMessage(e));
      },
    );
    return () => {
      current = false;
    };
  }, [log, shown, revision, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  if (error) return <Failed error={error} retry={retry} />;
  if (!result) return <LoadingFiles />;
  if (!result.commits.length) return <Note>No commits.</Note>;
  return (
    <>
      <ul>
        {result.commits.map((c) => (
          <li key={c.hash}>
            <Link
              href={commitPath(id, c.hash)}
              className="flex min-h-11 flex-col justify-center px-4 py-1.5 hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
            >
              <span className="truncate text-sm">{c.subject}</span>
              <span className="truncate text-xs text-muted-foreground">
                <span className="font-mono">{c.short}</span> · {c.author} ·{" "}
                <time dateTime={new Date(c.time).toISOString()}>
                  {ago(c.time)}
                </time>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {result.more && (
        <Button
          variant="ghost"
          className="m-2 min-h-11"
          onClick={() => setShown((n) => n + PAGE)}
        >
          Load more
        </Button>
      )}
    </>
  );
}
/** Uncommitted changes against HEAD, then the branch's commits. */
export function ChangesView({
  data,
  id,
}: {
  data: ConversationFilesState;
  id: string;
}) {
  if (data.loading) return <LoadingFiles />;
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
        <ul>
          {changes.map((change) => (
            <li key={change.path}>
              <ChangeRow change={change} href={changesPath(id, change.path)} />
            </li>
          ))}
        </ul>
      ) : (
        <Note>No uncommitted changes.</Note>
      )}
      {data.truncated && <Note>Showing the first 1,000 changes.</Note>}
      <Heading>Commits</Heading>
      <Commits data={data} id={id} />
    </div>
  );
}
