import {
  arr,
  bool,
  int,
  local,
  method,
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
/** What a new conversation's worktree starts from: a base ref, and the new git branch's name. */
const newWorktreeFields = {
  base: str({ min: 1 }),
  branch: str({ min: 1, max: 200 }),
};
export const newWorktree = obj(newWorktreeFields);
export type NewWorktree = Static<typeof newWorktree>;
export const worktreeStatus = obj({
  /** Porcelain entries, untracked files included. */
  changes: int({ min: 0 }),
  /** Commits of the git branch that no other branch or remote ref holds. */
  uniqueCommits: int({ min: 0 }),
});
export type WorktreeStatus = Static<typeof worktreeStatus>;
const status = method(obj({ id }), worktreeStatus);
const remove = method(
  obj({
    id,
    deleteBranch: bool(),
    /** What the owner saw and confirmed; more of either is refused as `worktree_changed`. */
    confirmed: worktreeStatus,
  }),
  obj({ branchDeleted: bool() }),
);
const worktrees = arr(worktree);
export const WorktreeData = local("alex.worktree-data", {
  version: 1,
  params: {},
  members: {
    worktrees,
    /** Idempotent by `id`: a ready row with the same git branch answers itself. */
    create: method(
      obj({ id, projectId: str(), ...newWorktreeFields }),
      obj({ worktree, cwd: str() }),
    ),
    /** Rolls back the create of `id` whose conversation failed to start. */
    rollback: method(obj({ id })),
    status,
    remove,
  },
});
export const Worktrees = remote("alex.worktrees", {
  version: 1,
  params: {},
  hostAddress: serverHost,
  variants: {
    owner: {
      state: { worktrees },
      methods: { status, remove },
    },
  },
});
