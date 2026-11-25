// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { switchBranch } from "@/features/projects/commands";
import type { GitBranchControl } from "@/features/projects/git-branch-control";
import { GitBranchPicker } from "./git-branch-picker";

vi.mock("@/features/projects/commands", () => ({
  projectBranches: vi.fn(async () => ({
    current: "main",
    local: ["main", "feature", "taken"],
    remote: ["origin/main"],
    elsewhere: ["taken"],
  })),
  switchBranch: vi.fn(async () => {
    throw new Error("Your changes conflict with that git branch.");
  }),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const container = document.createElement("div");
let root: ReturnType<typeof createRoot> | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  container.remove();
});
const status = { branch: "main", head: "abc1234", dirty: false };
async function render(control: GitBranchControl) {
  document.body.append(container);
  root ??= createRoot(container);
  await act(async () =>
    root?.render(
      <GitBranchPicker
        control={control}
        status={status}
        onSwitched={async () => {}}
      />,
    ),
  );
  await act(async () => container.querySelector("button")?.click());
}
const item = (name: string) =>
  document.querySelector<HTMLElement>(`[cmdk-item][data-value="${name}"]`);

it("picks a worktree base without touching the checkout, and keeps a refused switch open with its reason", async () => {
  const setBase = vi.fn();
  await render({ kind: "base", projectId: "p", base: "main", setBase });
  // Another worktree's git branch can still be a base.
  expect(item("taken")?.getAttribute("data-disabled")).toBe("false");
  await act(async () => item("taken")?.click());
  expect(setBase).toHaveBeenCalledWith("taken");
  expect(switchBranch).not.toHaveBeenCalled();
  await act(async () => root?.unmount());
  root = undefined;

  await render({ kind: "switch", projectId: "p", busy: "" });
  expect(item("taken")?.getAttribute("data-disabled")).toBe("true");
  await act(async () => item("feature")?.click());
  expect(switchBranch).toHaveBeenCalledTimes(1);
  expect(switchBranch).toHaveBeenCalledWith("p", "feature");
  expect(document.querySelector('[role="alert"]')?.textContent).toContain(
    "conflict",
  );
  expect(item("feature")).not.toBeNull();
});
