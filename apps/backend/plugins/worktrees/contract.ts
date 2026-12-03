import {
  arr,
  bool,
  int,
  local,
  method,
  nullable,
  opt,
  newWorktreeSchema,
  obj,
  oneOf,
  remote,
  serverHost,
  str,
  type Static,
} from "@alex/app/v1";

/** A conversation's ID (a UUIDv7): a worktree's ID, and its folder's name. */
const id = str({
  pattern:
    "^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
});
export const worktree = obj({
  /** The conversation's ID. */
  id,
  projectId: str(),
  path: str(),
  displayPath: str(),
  /** The git branch, without `refs/heads/`. */
  branch: str(),
  base: str(),
  /** `creating` rows are not listed. */
  state: oneOf(["ready", "removed"]),
  /** The folder is gone, polled like projects'. */
  missing: bool(),
  createdAt: int(),
});
export type Worktree = Static<typeof worktree>;
/** What removing a worktree would lose, as the owner confirms it. */
const losses = {
  /** Porcelain entries, untracked files included. */
  changes: int({ min: 0 }),
  /** Ignored files and folders, such as `.env` or `node_modules/`: removing deletes them too. */
  ignored: int({ min: 0 }),
  /** Commits of the git branch that no other branch or remote ref holds. */
  uniqueCommits: int({ min: 0 }),
};
export const worktreeStatus = obj({
  ...losses,
  /** The git branch the checkout is on (`null`: a detached HEAD). Removal needs it to be the worktree's own. */
  head: nullable(str()),
});
export type WorktreeStatus = Static<typeof worktreeStatus>;
export const confirmedLosses = obj(losses);
export type ConfirmedLosses = Static<typeof confirmedLosses>;
const status = method(obj({ id }), worktreeStatus);
const remove = method(
  obj({
    id,
    deleteBranch: bool(),
    /** What the owner saw and confirmed; more of any is refused as `worktree_changed`. */
    confirmed: confirmedLosses,
  }),
  obj({
    branchDeleted: bool(),
    /** Why the git branch was kept although the owner asked to delete it; the checkout is gone either way. */
    branchKept: opt(str()),
  }),
);
const lease = obj({ lease: str() });
const worktrees = arr(worktree);
export const WorktreeData = local("alex.worktree-data", {
  version: 2,
  params: {},
  members: {
    worktrees,
    /** Idempotent by `id`: a ready row with the same git branch answers itself, with `created: false`. */
    create: method(
      obj({ id, projectId: str(), worktree: newWorktreeSchema }),
      obj({ worktree, cwd: str(), created: bool() }),
    ),
    /**
     * Removes the worktree `id` that a create made (`created: true`) for a conversation whose start was refused
     * before any input was admitted. It removes nothing unless the checkout is still exactly as git made it.
     */
    rollback: method(obj({ id })),
    /**
     * Lets conversation `conversation` work in the worktree that conversation `worktree` works in (its own, or one it
     * shares), before it is created: its input is admitted as the worktree's, and its runs hold off the worktree's
     * removal. `shared: false` when there is no worktree (a project folder); a removed worktree is refused. Idempotent
     * for the same pair.
     */
    share: method(
      obj({ worktree: id, conversation: id }),
      obj({ shared: bool() }),
    ),
    /** Takes back a share whose conversation was refused before any input was admitted. */
    unshare: method(obj({ conversation: id })),
    status,
    remove,
    /** Admits input to conversation `id`: refused once its worktree is gone; a removal waits for the end of its admission. */
    admit: method(obj({ id: str() }), lease),
    endAdmission: method(obj({ id: str(), lease: str() })),
  },
});
/** What each tick gives `Worktrees`. */
export const WORKTREES_OWNER = ["worktrees", "status", "remove"] as const;
export const WORKTREES_WORKER = ["admit", "endAdmission"] as const;
export const Worktrees = remote("alex.worktrees", {
  // 2: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 2,
  params: {},
  hostAddress: serverHost,
  state: { worktrees },
  methods: {
    status,
    remove,
    /** A worker admits its own conversation's input; the conversation comes from its principal. */
    admit: method(obj({}), lease),
    endAdmission: method(lease),
  },
  ticks: {
    owner: { gives: WORKTREES_OWNER },
    worker: { gives: WORKTREES_WORKER },
  },
});
