import { useEffect, useState } from "react";
import { FolderGit2, RefreshCw } from "lucide-react";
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
/** A worktree's status, as loaded: the numbers, or why they couldn't be read. */
type Loaded = { status?: WorktreeStatus; error?: string };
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
  const [statuses, setStatuses] = useState<Record<string, Loaded>>({});
  const [fetched, setFetched] = useState<Titles>({});
  const [removing, setRemoving] = useState<Worktree>();
  async function load(id: string) {
    setStatuses((all) => ({ ...all, [id]: {} }));
    try {
      const status = await worktreeStatus(id);
      setStatuses((all) => ({ ...all, [id]: { status } }));
    } catch (error) {
      setStatuses((all) => ({ ...all, [id]: { error: errorMessage(error) } }));
    }
  }
  const missingStatus = ready
    .filter((w) => !(w.id in statuses))
    .map((w) => w.id)
    .join(",");
  // Loaded when the section opens, and for each worktree that appears while it is open.
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed by the IDs without a status.
  useEffect(() => {
    for (const id of missingStatus.split(",").filter(Boolean)) void load(id);
  }, [missingStatus]);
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
          <p className="flex items-center gap-2 px-4 py-3 text-sm text-muted-foreground">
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
                loaded={statuses[worktree.id]}
                onRefresh={() => void load(worktree.id)}
                onOpen={() => onOpenConversation(worktree.id)}
                onRemove={() => setRemoving(worktree)}
              />
            ))}
          </SettingsGroup>
        ))
      ) : (
        <SettingsGroup title="Worktrees">
          <p className="px-4 py-5 text-center text-sm text-muted-foreground">
            No worktrees. Start a conversation in a new worktree from the
            new-conversation page.
          </p>
        </SettingsGroup>
      )}
      <RemoveWorktreeDialog
        worktree={removing}
        loaded={removing && statuses[removing.id]}
        onClose={() => setRemoving(undefined)}
        onStatus={(id, status) =>
          setStatuses((all) => ({ ...all, [id]: { status } }))
        }
      />
    </>
  );
}

function WorktreeRow({
  worktree,
  title,
  loaded,
  onRefresh,
  onOpen,
  onRemove,
}: {
  worktree: Worktree;
  /** `null` once the conversation is known to be deleted; `undefined` while unknown. */
  title: string | null | undefined;
  loaded: Loaded | undefined;
  onRefresh: () => void;
  onOpen: () => void;
  onRemove: () => void;
}) {
  const status = loaded?.status;
  return (
    <Item>
      <ItemMedia
        className={
          worktree.missing ? "text-destructive" : "text-muted-foreground"
        }
      >
        <FolderGit2 />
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
        <ItemDescription className="flex items-center gap-1">
          {status ? (
            <span>
              {plural(status.changes, "uncommitted change")} ·{" "}
              {plural(status.uniqueCommits, "commit")} only on this git branch
            </span>
          ) : loaded?.error ? (
            <span className="text-destructive">{loaded.error}</span>
          ) : (
            <span className="flex items-center gap-2">
              <Spinner /> Checking changes…
            </span>
          )}
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Refresh ${worktree.branch}`}
            onClick={onRefresh}
          >
            <RefreshCw />
          </Button>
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
 * Confirms removing `worktree`, saying what it loses. The server checks the numbers again and refuses more than the
 * owner confirmed (`worktree_changed`); the dialog then shows the new numbers and asks again.
 */
export function RemoveWorktreeDialog({
  worktree,
  loaded,
  onClose,
  onStatus,
}: {
  worktree: Worktree | undefined;
  loaded: Loaded | undefined;
  onClose: () => void;
  onStatus: (id: string, status: WorktreeStatus) => void;
}) {
  const status = loaded?.status;
  const [deleteBranch, setDeleteBranch] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [changed, setChanged] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each opening starts over.
  useEffect(() => {
    setDeleteBranch(undefined);
    setError("");
    setChanged(false);
  }, [worktree?.id]);
  // The git branch goes too by default only when no other ref holds its commits.
  const deleting = deleteBranch ?? status?.uniqueCommits === 0;
  async function confirm() {
    if (!worktree || !status) return;
    setBusy(true);
    setError("");
    try {
      await removeWorktree({
        id: worktree.id,
        deleteBranch: deleting,
        confirmed: status,
      });
      onClose();
    } catch (reason) {
      if (reason instanceof PluginError && reason.code === "worktree_changed") {
        onStatus(worktree.id, reason.details as WorktreeStatus);
        setChanged(true);
      } else if (
        reason instanceof PluginError &&
        reason.code === "worktree_busy"
      )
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
          <p role="alert" className="text-sm">
            The worktree changed since you looked. Check the new numbers.
          </p>
        )}
        {!status ? (
          loaded?.error ? (
            <p role="alert" className="text-sm text-destructive">
              {loaded.error}
            </p>
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner /> Checking changes…
            </p>
          )
        ) : (
          <>
            {status.changes > 0 && (
              <p className="text-sm text-destructive">
                {plural(status.changes, "uncommitted change")} will be lost.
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
              <p className="text-sm text-destructive">
                {plural(status.uniqueCommits, "commit")} that no other branch
                has will be lost.
              </p>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={busy || !status}
            onClick={() => void confirm()}
          >
            {busy
              ? "Removing…"
              : status && status.changes > 0
                ? "Discard changes and remove"
                : "Remove worktree"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
