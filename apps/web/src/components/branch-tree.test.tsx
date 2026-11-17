// @vitest-environment happy-dom
import { act, createRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { BranchTree } from "@plugins/chat/contract";
import { BranchTreePicker } from "./branch-tree";

const tree: BranchTree = {
  nodes: [
    { entry: "1", parent: null, branch: "1", role: "user", text: "Add login" },
    { entry: "2", parent: "1", branch: "1", role: "assistant", text: "Done" },
    { entry: "3", parent: "2", branch: "1", role: "user", text: "Use OAuth" },
  ],
  branches: [{ id: "1", label: null }],
  current: "1",
  position: "3",
};
vi.mock("@/features/conversations/commands", () => ({
  branchTree: async () => tree,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;
afterEach(async () => {
  await act(async () => root?.unmount());
  container.remove();
});

it("starts at the position, moves with the keys, and picks with Enter", async () => {
  const pick = vi.fn(async () => {});
  const onClose = vi.fn();
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      <BranchTreePicker
        conversation="c"
        title="Login"
        open
        onClose={onClose}
        pick={pick}
        anchor={createRef()}
      />,
    ),
  );
  await act(async () => {});
  const element = document.querySelector<HTMLElement>('[role="tree"]');
  expect(element).not.toBeNull();
  const selected = () =>
    document.querySelector('[role="treeitem"][aria-selected="true"]')
      ?.textContent;
  expect(selected()).toContain("Use OAuth");
  const key = (name: string) =>
    act(async () => {
      element?.dispatchEvent(
        new KeyboardEvent("keydown", { key: name, bubbles: true }),
      );
    });
  await key("ArrowUp");
  expect(selected()).toContain("Done");
  await key("Home");
  expect(selected()).toContain("Add login");
  await key("Enter");
  expect(pick).toHaveBeenCalledWith(1);
  expect(onClose).toHaveBeenCalled();
});

it("keeps a refused pick's reason in the open picker", async () => {
  const pick = vi.fn(async () => {
    throw new Error("Stop the conversation first");
  });
  const onClose = vi.fn();
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      <BranchTreePicker
        conversation="c"
        title="Login"
        open
        onClose={onClose}
        pick={pick}
        anchor={createRef()}
      />,
    ),
  );
  await act(async () => {});
  await act(async () => {
    document
      .querySelector<HTMLElement>('[role="treeitem"]')
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  expect(document.querySelector('[role="alert"]')?.textContent).toBe(
    "Stop the conversation first",
  );
  expect(onClose).not.toHaveBeenCalled();
});
