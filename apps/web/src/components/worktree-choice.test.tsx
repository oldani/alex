// @vitest-environment happy-dom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { projectBranches } from "@/features/projects/commands";
import {
  defaultBranchName,
  useWorktreeDraft,
  type WorktreeDraft,
} from "@/features/worktrees/use-worktree-draft";
import { WorktreeChoice } from "./worktree-choice";

vi.mock("@/features/projects/commands", () => ({
  projectBranches: vi.fn(async () => ({
    current: "main",
    local: ["main", "feature"],
    remote: ["origin/main"],
  })),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let latest: WorktreeDraft | undefined;
const firstId = "019a0000-0000-7000-8000-00000000aaaa";
function Harness({ git, nextId = firstId }: { git: boolean; nextId?: string }) {
  const [enabled, setEnabled] = useState(false);
  const worktree = useWorktreeDraft({
    nextId,
    projectId: "p",
    available: git,
    enabled,
    setEnabled,
  });
  latest = worktree;
  return <WorktreeChoice worktree={worktree} />;
}
const container = document.createElement("div");
let root: ReturnType<typeof createRoot> | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  container.remove();
});
async function render(git: boolean) {
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root?.render(<Harness git={git} />));
}

it("starts in the project folder, and a new worktree defaults to the current git branch and alex/<short>", async () => {
  await render(true);
  const trigger = container.querySelector("button");
  expect(trigger?.textContent).toBe("in the project folder");
  expect(latest?.blocked()).toBe("");
  expect(projectBranches).not.toHaveBeenCalled();

  await act(async () => trigger?.click());
  const worktree = [...document.querySelectorAll("label")].find(
    (label) => label.textContent === "New worktree",
  );
  await act(async () => worktree?.click());
  await act(async () => {});
  expect(latest?.enabled).toBe(true);
  expect(latest?.base).toBe("main");
  expect(latest?.branch).toBe(defaultBranchName(firstId));
  expect(latest?.branch).toMatch(/^alex\/[0-9a-f]{8}$/);
  const input = document.querySelector<HTMLInputElement>("#worktree-branch");
  expect(input?.value).toBe(latest?.branch);
  expect(document.body.textContent).toContain("origin/main");

  const shown = latest;
  let taken: ReturnType<WorktreeDraft["take"]> | undefined;
  await act(async () => {
    taken = shown?.take();
  });
  expect(taken).toEqual({ base: "main", branch: shown?.branch });
  const nextId = "019a0000-0000-7000-8000-00000000bbbb";
  await act(async () => root?.render(<Harness git nextId={nextId} />));
  expect(latest?.branch).toBe(defaultBranchName(nextId));
});
