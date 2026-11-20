import { useEffect, useState } from "react";
import { FolderGit2 } from "lucide-react";
import { PluginError } from "@alex/app/v1";
import type { Worktree, WorktreeStatus } from "@plugins/worktrees/contract";
import type { ProjectsData } from "@/features/projects/use-projects";
import type { WorktreesData } from "@/features/worktrees/use-worktrees";
import { removeWorktree, worktreeStatus } from "@/features/worktrees/commands";
import { CopyPathButton } from "@/features/worktrees/copy-path-button";
import { getConversation } from "@/features/conversations/commands";
import { errorMessage } from "@/lib/api";
import { SettingsGroup } from "@/components/settings-section";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { Spinner } from "@/components/ui/spinner";

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;
/** A conversation's title, `null` once it is known to be deleted. */
type Titles = Record<string, string | null>;

export function WorktreeSettings({
  worktrees,
  projects,
  titles: listed,
  onOpenConversation,
}: {
  worktrees: WorktreesData;
  projects: ProjectsData;
  /** Titles of the conversations the page has listed, by ID. */
  titles: ReadonlyMap<string, string>;
  onOpenConversation: (id: string) => void;
}) {
  const ready = worktrees.worktrees.filter((w) => w.state === "ready");
  const [fetched, setFetched] = useState<Titles>({});
  const [removing, setRemoving] = useState<Worktree>();
  const [notice, setNotice] = useState("");
  const unknownTitles = ready
    .filter((w) => !listed.has(w.id) && !(w.id in fetched))
    .map((w) => w.id)
    .join(",");
  // Older conversations aren't in the live list: ask the catalog, which says when one was deleted.
  useEffect(() => {
    for (const id of unknownTitles.split(",").filter(Boolean))
      getConversation(id).then(
        (row) => setFetched((all) => ({ ...all, [id]: row.title })),
        (error) => {
          if (
            error instanceof PluginError &&
            error.code === "conversation_not_found"
          )
            setFetched((all) => ({ ...all, [id]: null }));
        },
      );
  }, [unknownTitles]);
  const title = (id: string) => listed.get(id) ?? fetched[id];

  const groups = new Map<string, { name: string; rows: Worktree[] }>();
  for (const worktree of ready) {
    const project = projects.projects.find((p) => p.id === worktree.projectId);
    const key = project?.id ?? "";
    const group = groups.get(key) ?? {
      name: project?.name ?? "Removed projects",
      rows: [],
    };
    group.rows.push(worktree);
    groups.set(key, group);
  }
  // Removed projects come last.
  const ordered = [...groups.entries()].sort(
    ([a], [b]) => Number(a === "") - Number(b === ""),
  );
  return (
    <>
      {notice && (
        <Alert>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}
      {worktrees.error && (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-col items-start gap-3">
            {worktrees.error}
            <Button variant="outline" onClick={worktrees.reload}>
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {worktrees.loading && !worktrees.error ? (
        <SettingsGroup title="Worktrees">
          <p className="flex items-center gap-2 px-4 py-3 text-base text-muted-foreground">
            <Spinner /> Loading worktrees…
          </p>
        </SettingsGroup>
      ) : ordered.length ? (
        ordered.map(([key, group], index) => (
          <SettingsGroup
            key={key}
            title={group.name}
            {...(index === ordered.length - 1
              ? {
                  description:
                    "Each conversation started in a new worktree has its own checkout and git branch. Alex never removes one on its own.",
                }
              : {})}
          >
            {group.rows.map((worktree) => (
              <WorktreeRow
                key={worktree.id}
                worktree={worktree}
                title={title(worktree.id)}
                onOpen={() => onOpenConversation(worktree.id)}
                onRemove={() => {
                  setNotice("");
                  setRemoving(worktree);
                }}
              />
            ))}
          </SettingsGroup>
        ))
      ) : (
        <SettingsGroup title="Worktrees">
          <p className="px-4 py-5 text-center text-base text-muted-foreground">
            No worktrees. Start a conversation in a new worktree from the
            new-conversation page.
          </p>
        </SettingsGroup>
      )}
      <RemoveWorktreeDialog
        worktree={removing}
        onClose={(result) => {
          setRemoving(undefined);
          if (result?.branchKept) setNotice(result.branchKept);
        }}
      />
    </>
  );
}

function WorktreeRow({
  worktree,
  title,
  onOpen,
  onRemove,
}: {
  worktree: Worktree;
  /** `null` once the conversation is known to be deleted; `undefined` while unknown. */
  title: string | null | undefined;
  onOpen: () => void;
  onRemove: () => void;
}) {
  return (
    <Item>
      <ItemMedia
        className={
          worktree.missing ? "text-destructive" : "text-muted-foreground"
        }
      >
        <FolderGit2 className="size-4.5" />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="min-w-0">
          <span className="truncate">{worktree.branch}</span>
          {worktree.missing && (
            <Badge variant="destructive">Folder not found</Badge>
          )}
        </ItemTitle>
        <ItemDescription className="truncate" title={worktree.path}>
          {worktree.displayPath}
        </ItemDescription>
        <ItemDescription className="truncate">
          {title === null ? "Conversation deleted" : (title ?? "…")}
        </ItemDescription>
      </ItemContent>
      <ItemFooter className="justify-start gap-2">
        {title !== null && (
          <Button variant="outline" size="sm" onClick={onOpen}>
            Open conversation
          </Button>
        )}
        <CopyPathButton path={worktree.path} />
        <ItemActions className="ms-auto">
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive"
            onClick={onRemove}
          >
            Remove…
          </Button>
        </ItemActions>
      </ItemFooter>
    </Item>
  );
}

/**
 * Confirms removing `worktree`, saying what it loses, from numbers read when it opens. The server reads them again
 * and refuses more than the owner confirmed (`worktree_changed`); the dialog then shows the new numbers and asks
 * again. A checkout that left its git branch can't be removed until it's back on it.
 */
export function RemoveWorktreeDialog({
  worktree,
  onClose,
}: {
  worktree: Worktree | undefined;
  /** With the removal's result, or nothing when cancelled. */
  onClose: (result?: { branchDeleted: boolean; branchKept?: string }) => void;
}) {
  const [status, setStatus] = useState<WorktreeStatus>();
  const [deleteBranch, setDeleteBranch] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [changed, setChanged] = useState(false);
  const id = worktree?.id;
  // Each opening starts over from fresh numbers.
  useEffect(() => {
    setStatus(undefined);
    setDeleteBranch(undefined);
    setError("");
    setChanged(false);
    if (!id) return;
    let current = true;
    worktreeStatus(id).then(
      (value) => {
        if (current) setStatus(value);
      },
      (reason) => {
        if (current) setError(errorMessage(reason));
      },
    );
    return () => {
      current = false;
    };
  }, [id]);
  const moved = !!worktree && !!status && status.head !== worktree.branch;
  // The git branch goes too by default only when no other ref holds its commits.
  const deleting = deleteBranch ?? status?.uniqueCommits === 0;
  async function confirm() {
    if (!worktree || !status) return;
    setBusy(true);
    setError("");
    try {
      const { changes, ignored, uniqueCommits } = status;
      onClose(
        await removeWorktree({
          id: worktree.id,
          deleteBranch: deleting,
          confirmed: { changes, ignored, uniqueCommits },
        }),
      );
    } catch (reason) {
      const code = reason instanceof PluginError ? reason.code : undefined;
      if (code === "worktree_changed" || code === "worktree_moved") {
        setStatus((reason as PluginError).details as WorktreeStatus);
        setChanged(code === "worktree_changed");
      } else if (code === "worktree_busy")
        setError("Stop the conversation first.");
      else setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }
  return (
    <AlertDialog
      open={!!worktree}
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove worktree?</AlertDialogTitle>
          <AlertDialogDescription>
            This deletes the folder {worktree?.displayPath}. The conversation
            stays, but it can't send messages any more.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {changed && (
          <p role="alert" className="text-base">
            The worktree changed since you looked. Check the new numbers.
          </p>
        )}
        {!status ? (
          !error && (
            <p className="flex items-center gap-2 text-base text-muted-foreground">
              <Spinner /> Checking changes…
            </p>
          )
        ) : moved ? (
          <p role="alert" className="text-base text-destructive">
            The worktree is{" "}
            {status.head === null
              ? "on a detached HEAD"
              : `on git branch ${status.head}`}
            , not {worktree?.branch}. Switch it back to {worktree?.branch}, or
            keep its commits on a branch, before you remove it.
          </p>
        ) : (
          <>
            {status.changes > 0 && (
              <p className="text-base text-destructive">
                {plural(status.changes, "uncommitted change")} will be lost.
              </p>
            )}
            {status.ignored > 0 && (
              <p className="text-base text-destructive">
                {plural(
                  status.ignored,
                  "ignored file or folder",
                  "ignored files or folders",
                )}
                , such as .env or node_modules, will be deleted.
              </p>
            )}
            <Field orientation="horizontal">
              <Checkbox
                id="delete-worktree-branch"
                checked={deleting}
                onCheckedChange={(checked) => setDeleteBranch(checked)}
              />
              <FieldLabel htmlFor="delete-worktree-branch">
                Also delete branch <code>{worktree?.branch}</code>
              </FieldLabel>
            </Field>
            {deleting && status.uniqueCommits > 0 && (
              <p className="text-base text-destructive">
                {plural(status.uniqueCommits, "commit")} that no other branch
                has will be lost.
              </p>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="text-base text-destructive">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={busy || !status || moved}
            onClick={() => void confirm()}
          >
            {busy
              ? "Removing…"
              : status && (status.changes > 0 || status.ignored > 0)
                ? "Discard changes and remove"
                : "Remove worktree"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
