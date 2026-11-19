// @vitest-environment happy-dom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { PluginError } from "@alex/app/v1";
import type { Worktree, WorktreeStatus } from "@plugins/worktrees/contract";
import { removeWorktree } from "@/features/worktrees/commands";
import { RemoveWorktreeDialog } from "./worktree-settings";

vi.mock("@/features/worktrees/commands", () => ({
  removeWorktree: vi.fn(),
  worktreeStatus: vi.fn(),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const worktree: Worktree = {
  id: "w",
  projectId: "p",
  path: "/home/me/.alex/worktrees/w/alex",
  displayPath: "~/.alex/worktrees/w/alex",
  branch: "alex/1234abcd",
  base: "main",
  state: "ready",
  missing: false,
  createdAt: 1,
};
let closed = 0;
function Harness({ initial }: { initial: WorktreeStatus }) {
  const [status, setStatus] = useState(initial);
  const [open, setOpen] = useState(true);
  return (
    <RemoveWorktreeDialog
      worktree={open ? worktree : undefined}
      loaded={{ status }}
      onClose={() => {
        closed++;
        setOpen(false);
      }}
      onStatus={(_, next) => setStatus(next)}
    />
  );
}
const container = document.createElement("div");
let root: ReturnType<typeof createRoot> | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  container.remove();
  closed = 0;
  vi.mocked(removeWorktree).mockReset();
});
async function render(initial: WorktreeStatus) {
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root?.render(<Harness initial={initial} />));
}
const dialog = () => document.querySelector('[role="alertdialog"]');
const checkbox = () => document.querySelector<HTMLElement>('[role="checkbox"]');
const button = (label: string) => {
  const found = [...document.querySelectorAll("button")].find(
    (b) => b.textContent === label,
  );
  if (!found) throw new Error(`Button not found: ${label}`);
  return found;
};

it("deletes the git branch by default only when no other ref holds its commits", async () => {
  vi.mocked(removeWorktree).mockResolvedValue({ branchDeleted: true });
  await render({ changes: 0, uniqueCommits: 0 });
  expect(checkbox()?.getAttribute("aria-checked")).toBe("true");
  await act(async () => button("Remove worktree").click());
  expect(removeWorktree).toHaveBeenCalledExactlyOnceWith({
    id: "w",
    deleteBranch: true,
    confirmed: { changes: 0, uniqueCommits: 0 },
  });
  expect(closed).toBe(1);
});

it("says what is lost, and asks again with the new numbers when the worktree changed", async () => {
  vi.mocked(removeWorktree)
    .mockRejectedValueOnce(
      new PluginError("worktree_changed", "changed", {
        changes: 3,
        uniqueCommits: 2,
      }),
    )
    .mockResolvedValueOnce({ branchDeleted: false });
  await render({ changes: 1, uniqueCommits: 2 });
  expect(checkbox()?.getAttribute("aria-checked")).toBe("false");
  expect(dialog()?.textContent).toContain("1 uncommitted change will be lost");
  expect(dialog()?.textContent).not.toContain("no other branch");
  await act(async () => checkbox()?.click());
  expect(dialog()?.textContent).toContain(
    "2 commits that no other branch has will be lost",
  );
  await act(async () => checkbox()?.click());

  await act(async () => button("Discard changes and remove").click());
  expect(closed).toBe(0);
  expect(dialog()?.textContent).toContain("changed since you looked");
  expect(dialog()?.textContent).toContain("3 uncommitted changes will be lost");
  await act(async () => button("Discard changes and remove").click());
  expect(vi.mocked(removeWorktree).mock.calls.map(([input]) => input)).toEqual([
    {
      id: "w",
      deleteBranch: false,
      confirmed: { changes: 1, uniqueCommits: 2 },
    },
    {
      id: "w",
      deleteBranch: false,
      confirmed: { changes: 3, uniqueCommits: 2 },
    },
  ]);
  expect(closed).toBe(1);
});
