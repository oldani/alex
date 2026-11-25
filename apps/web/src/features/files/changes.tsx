import { type ReactNode, useCallback, useEffect, useState } from "react";
import type { Change, Stage, WorkingChange } from "@plugins/files/contract";
import { ScanSearch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useFolderFiles, useQuery } from "./use-folder-files";
import { usePanel } from "@/lib/panel";
import { PathTree, type RowMenu } from "./path-tree";
import { openReview } from "@/features/reviews/review-store";
import { errorMessage } from "@/lib/api";
import { useOptimisticCall } from "@/lib/optimistic";
import {
  DiscardDialog,
  type DiscardRequest,
  newFiles,
  useFolderWorking,
} from "./discard-dialog";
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
export function Note({ children }: { children: string }) {
  return <p className="px-4 py-3 text-sm text-muted-foreground">{children}</p>;
}
/** Changed files as a tree with git marks; a tap prefetches the diff and opens it. */
export function ChangeTree({
  changes,
  commit,
  stage,
  memory,
  menu,
}: {
  changes: readonly Change[];
  commit?: string;
  /** Which part of uncommitted changes the rows open. */
  stage?: Stage;
  memory: string;
  menu?: RowMenu;
}) {
  const data = useFolderFiles();
  const { open } = usePanel();
  return (
    <PathTree
      paths={changes.map((c) => c.path)}
      changes={changes}
      memory={memory}
      fit
      {...(menu ? { menu } : {})}
      onOpen={(path) => {
        data.prefetch(data.queries.diff(path, commit, stage));
        open(
          commit
            ? { view: "commit", hash: commit, path }
            : { view: "changes", path, ...(stage ? { stage } : {}) },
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
/** A section's heading with its actions at the end. */
function Section({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-2 pe-2">
      <Heading>{title}</Heading>
      {children && <div className="flex gap-1">{children}</div>}
    </div>
  );
}
/** A section header's action. */
function SectionButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="pointer-coarse:min-h-11"
      onClick={onClick}
    >
      {children}
    </Button>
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
/** Where a guess moves the parts of `paths`. */
type Move = { paths: readonly string[]; to: Stage };
/** Moves each part as staging or unstaging would, so the lists change at once. */
export function moveParts(
  changes: readonly WorkingChange[],
  { paths, to }: Move,
): WorkingChange[] {
  const moved = new Set(paths);
  return changes.flatMap((c): WorkingChange[] => {
    if (!moved.has(c.path)) return [c];
    if (to === "staged") {
      if (c.staged === "added" && c.unstaged === "deleted") return [];
      const staged =
        c.staged === "added"
          ? "added"
          : c.unstaged === "untracked"
            ? "added"
            : (c.unstaged ?? c.staged ?? "modified");
      return [
        {
          path: c.path,
          status:
            staged === "added"
              ? "added"
              : c.status === "conflicted"
                ? "modified"
                : c.status,
          staged,
          unstaged: null,
        },
      ];
    }
    if (c.staged === null) return [c];
    const unstaged =
      c.staged === "added" ? "untracked" : (c.unstaged ?? c.staged);
    return [
      {
        path: c.path,
        status: unstaged === "untracked" ? "untracked" : c.status,
        staged: null,
        unstaged,
      },
    ];
  });
}
/** A section's marks: each row shows that section's part. */
const stagedMarks = (changes: readonly WorkingChange[]): Change[] =>
  changes.map((c) => ({ path: c.path, status: c.staged ?? c.status }));
const unstagedMarks = (changes: readonly WorkingChange[]): Change[] =>
  changes.map((c) => ({
    path: c.path,
    status: c.status === "conflicted" ? "conflicted" : (c.unstaged ?? c.status),
  }));
/** The changed paths under `folder` in a section; a folder itself is never sent. */
const under = (changes: readonly WorkingChange[], folder: string) =>
  changes.map((c) => c.path).filter((p) => p.startsWith(`${folder}/`));
const copyPath = (path: string) => ({
  label: "Copy path",
  onSelect: () => void navigator.clipboard.writeText(path),
});
/** Unsent commit messages by folder, kept while the page lives, so closing the panel loses nothing. */
const commitMessages = new Map<string, string>();
/** A commit message and its button: Commit what is staged, or Commit all when nothing is. */
function CommitBox({ show, staged }: { show: boolean; staged: boolean }) {
  const data = useFolderFiles();
  const key = data.key ?? "";
  const [message, setMessage] = useState(() => commitMessages.get(key) ?? "");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<
    { kind: "done"; hash: string } | { kind: "failed"; error: string } | null
  >(null);
  const edit = (text: string) => {
    setMessage(text);
    if (text) commitMessages.set(key, text);
    else commitMessages.delete(key);
  };
  const ready = message.trim() !== "" && !pending;
  const submit = () => {
    if (!ready) return;
    setPending(true);
    setResult(null);
    data.actions.commit(message, !staged).then(
      ({ hash }) => {
        setPending(false);
        edit("");
        setResult({ kind: "done", hash });
      },
      (error) => {
        setPending(false);
        setResult({ kind: "failed", error: errorMessage(error) });
      },
    );
  };
  if (!show && result?.kind !== "done") return null;
  return (
    <div className="flex flex-col gap-2 px-4 pt-3">
      {show && (
        <>
          <Textarea
            aria-label="Commit message"
            placeholder="Commit message"
            value={message}
            onChange={(event) => edit(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                submit();
              }
            }}
          />
          <Button
            type="button"
            size="sm"
            className="self-end pointer-coarse:min-h-11"
            disabled={!ready}
            onClick={submit}
          >
            {pending && <Spinner data-icon="inline-start" />}
            {staged ? "Commit" : "Commit all"}
          </Button>
        </>
      )}
      {result?.kind === "done" && (
        <p role="status" className="text-xs text-muted-foreground">
          Committed <span className="font-mono">{result.hash.slice(0, 7)}</span>
        </p>
      )}
      {result?.kind === "failed" && (
        <p
          role="alert"
          className="text-xs whitespace-pre-wrap text-destructive"
        >
          {result.error}
        </p>
      )}
    </div>
  );
}
/** The branch, the commit box, staged changes, the other changes, then the branch's commits. */
export function ChangesView() {
  const data = useFolderFiles();
  const [failed, setFailed] = useState("");
  const fail = useCallback(
    (error: unknown) => setFailed(errorMessage(error)),
    [],
  );
  const [changes, guess] = useOptimisticCall(data.changes, moveParts, fail);
  const [discarding, setDiscarding] = useState<DiscardRequest | null>(null);
  const working = useFolderWorking(data.conversation);
  if (!data.repo) return <Note>Not a git repository.</Note>;
  const { repo } = data;
  const parent = data.conversation;
  const staged = changes.filter((c) => c.staged !== null);
  const unstaged = changes.filter(
    (c) => c.unstaged !== null || c.status === "conflicted",
  );
  const conflicted = new Set(
    unstaged.filter((c) => c.status === "conflicted").map((c) => c.path),
  );
  // Discard refuses conflicts, so Discard all leaves them out.
  const discardable = unstaged
    .map((c) => c.path)
    .filter((p) => !conflicted.has(p));
  const move = (paths: readonly string[], to: Stage) => {
    if (!paths.length) return;
    setFailed("");
    guess({ paths, to }, () =>
      to === "staged" ? data.actions.stage(paths) : data.actions.unstage(paths),
    );
  };
  const stagedMenu: RowMenu = ({ kind, path }) =>
    kind === "file"
      ? [
          { label: "Unstage", onSelect: () => move([path], "unstaged") },
          {
            label: "Discard…",
            destructive: true,
            onSelect: () => setDiscarding({ paths: [path], scope: "all" }),
          },
          copyPath(path),
        ]
      : [
          {
            label: "Unstage folder",
            onSelect: () => move(under(staged, path), "unstaged"),
          },
          copyPath(path),
        ];
  const unstagedMenu: RowMenu = ({ kind, path }) =>
    kind === "file"
      ? [
          { label: "Stage", onSelect: () => move([path], "staged") },
          ...(conflicted.has(path)
            ? []
            : [
                {
                  label: "Discard…",
                  destructive: true,
                  onSelect: () =>
                    setDiscarding({ paths: [path], scope: "unstaged" }),
                },
              ]),
          copyPath(path),
        ]
      : [
          {
            label: "Stage folder",
            onSelect: () => move(under(unstaged, path), "staged"),
          },
          copyPath(path),
        ];
  return (
    <div className="h-full overflow-y-auto overscroll-contain pb-4">
      {failed && <ActionError error={failed} dismiss={() => setFailed("")} />}
      <div className="flex items-center gap-2 px-4 pt-3 pe-2">
        <p className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
          {repo.branch ?? "detached"}
          {repo.head ? ` · ${repo.head.slice(0, 7)}` : ""}
        </p>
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
      <CommitBox show={changes.length > 0} staged={staged.length > 0} />
      {staged.length > 0 && (
        <>
          <Section title={`Staged (${staged.length})`}>
            <SectionButton
              onClick={() =>
                move(
                  staged.map((c) => c.path),
                  "unstaged",
                )
              }
            >
              Unstage all
            </SectionButton>
          </Section>
          <ChangeTree
            changes={stagedMarks(staged)}
            stage="staged"
            menu={stagedMenu}
            memory={`${data.key}:staged`}
          />
        </>
      )}
      <Section title={`Changes (${unstaged.length})`}>
        {unstaged.length > 0 && (
          <SectionButton
            onClick={() =>
              move(
                unstaged.map((c) => c.path),
                "staged",
              )
            }
          >
            Stage all
          </SectionButton>
        )}
        {discardable.length > 0 && (
          <SectionButton
            onClick={() =>
              setDiscarding({ paths: discardable, scope: "unstaged" })
            }
          >
            Discard all…
          </SectionButton>
        )}
      </Section>
      {unstaged.length ? (
        <ChangeTree
          changes={unstagedMarks(unstaged)}
          stage="unstaged"
          menu={unstagedMenu}
          memory={`${data.key}:changes`}
        />
      ) : (
        !changes.length && <Note>No uncommitted changes.</Note>
      )}
      {data.truncated && <Note>Showing the first 1,000 changes.</Note>}
      <Heading>Commits</Heading>
      <Commits />
      <DiscardDialog
        request={discarding}
        deleted={discarding ? newFiles(changes, discarding) : 0}
        working={working}
        discard={({ paths, scope }) => data.actions.discard(paths, scope)}
        onClose={() => setDiscarding(null)}
      />
    </div>
  );
}
