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

it("commits a worktree only after choosing a base, preserves it on back/dismiss, and creates its generated branch on send", async () => {
  await render(true);
  const trigger = container.querySelector("button");
  expect(trigger?.textContent).toContain("Current checkout · main");
  expect(latest?.blocked()).toBe("");
  expect(projectBranches).toHaveBeenCalled();

  const button = (label: string) => {
    const found = [...document.querySelectorAll("button")].find(
      (element) =>
        element !== trigger &&
        (element.textContent?.includes(label) ||
          element.getAttribute("aria-label") === label),
    );
    if (!found) throw new Error(`Button not found: ${label}`);
    return found;
  };
  const click = async (label: string) => act(async () => button(label).click());
  await act(async () => trigger?.click());
  await act(async () =>
    button("Current checkout").dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    ),
  );
  expect(document.activeElement).toBe(button("New worktree"));
  await click("New worktree");
  expect(latest?.enabled).toBe(false);
  expect(document.activeElement?.getAttribute("aria-label")).toBe(
    "Search Git branches",
  );
  await click("Back to destinations");
  expect(latest?.enabled).toBe(false);
  await click("New worktree");
  expect(document.body.textContent).toContain("origin/main");
  const remote = document.querySelector<HTMLElement>(
    '[cmdk-item][data-value="origin/main"]',
  );
  expect(remote).not.toBeNull();
  await act(async () => remote?.click());
  expect(latest?.enabled).toBe(true);
  expect(latest?.base).toBe("origin/main");
  expect(latest?.branch).toBe(defaultBranchName(firstId));
  expect(latest?.branch).toMatch(/^alex\/[0-9a-f]{8}$/);
  expect(container.textContent).toContain(`Creates ${latest?.branch} on send`);
  expect(trigger?.textContent).toContain("New worktree · origin/main");

  await act(async () => trigger?.click());
  await click("New worktree");
  await act(async () =>
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    ),
  );
  expect(latest?.base).toBe("origin/main");
  expect(latest?.enabled).toBe(true);
  await act(async () => trigger?.click());
  await click("Current checkout");
  expect(latest?.enabled).toBe(false);
  expect(trigger?.textContent).toContain("Current checkout · main");
  await act(async () => trigger?.click());
  await click("New worktree");
  const local = document.querySelector<HTMLElement>(
    '[cmdk-item][data-value="main"]',
  );
  await act(async () => local?.click());
  expect(latest?.base).toBe("main");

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
