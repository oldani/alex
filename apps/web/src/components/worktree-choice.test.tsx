// @vitest-environment happy-dom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import type { Repo } from "@plugins/files/contract";
import {
  defaultBranchName,
  useWorktreeDraft,
  type WorktreeDraft,
} from "@/features/worktrees/use-worktree-draft";
import { WorktreeChoice } from "./worktree-choice";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let latest: WorktreeDraft | undefined;
const firstId = "019a0000-0000-7000-8000-00000000aaaa";
function Harness({ repo, nextId = firstId }: { repo: Repo; nextId?: string }) {
  const [enabled, setEnabled] = useState(false);
  const worktree = useWorktreeDraft({
    nextId,
    projectId: "p",
    available: true,
    enabled,
    setEnabled,
    repo,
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
const main = { branch: "main", head: "abc1234" };

it("starts a worktree from the checkout's git branch, following a switch until a base is picked", async () => {
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root?.render(<Harness repo={main} />));
  const trigger = container.querySelector("button");
  expect(trigger?.textContent).toContain("Current checkout");
  const button = (label: string) => {
    const found = [...document.querySelectorAll("button")].find(
      (element) => element !== trigger && element.textContent?.includes(label),
    );
    if (!found) throw new Error(`Button not found: ${label}`);
    return found;
  };
  // One choice, no base step: the worktree starts from the git branch the checkout is on.
  await act(async () => trigger?.click());
  await act(async () =>
    button("Current checkout").dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    ),
  );
  expect(document.activeElement).toBe(button("New worktree"));
  await act(async () => button("New worktree").click());
  expect(latest?.enabled).toBe(true);
  expect(latest?.base).toBe("main");
  expect(latest?.blocked()).toBe("");
  expect(latest?.branch).toBe(defaultBranchName(firstId));
  expect(container.textContent).toContain(`Creates ${latest?.branch} on send`);

  // The checkout switched elsewhere (or detached): the default follows it.
  await act(async () =>
    root?.render(<Harness repo={{ branch: "feature", head: "def5678" }} />),
  );
  expect(latest?.base).toBe("feature");
  await act(async () =>
    root?.render(<Harness repo={{ branch: null, head: "def5678" }} />),
  );
  expect(latest?.base).toBe("def5678");
  // A base picked in the composer's git branch picker stays.
  await act(async () => latest?.setBase("origin/main"));
  await act(async () => root?.render(<Harness repo={main} />));
  expect(latest?.base).toBe("origin/main");

  const shown = latest;
  let taken: ReturnType<WorktreeDraft["take"]> | undefined;
  await act(async () => {
    taken = shown?.take();
  });
  expect(taken).toEqual({ base: "origin/main", branch: shown?.branch });
  expect(latest?.base).toBe("main");
  const nextId = "019a0000-0000-7000-8000-00000000bbbb";
  await act(async () => root?.render(<Harness repo={main} nextId={nextId} />));
  expect(latest?.branch).toBe(defaultBranchName(nextId));
});
