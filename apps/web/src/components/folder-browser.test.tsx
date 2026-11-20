// @vitest-environment happy-dom
import { act, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { DirectoryListing } from "@plugins/projects/contract";
import { listDirectories } from "@/features/projects/commands";
import { FolderBrowser } from "./folder-browser";

vi.mock("@/features/projects/commands", () => ({ listDirectories: vi.fn() }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const home: DirectoryListing = {
  path: "/home/me",
  displayPath: "~",
  home: "/home/me",
  parent: "/home",
  truncated: false,
  entries: [
    { name: "repo", path: "/home/me/repo", hidden: false, isGitRoot: false },
  ],
};
const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;
afterEach(async () => {
  await act(async () => root?.unmount());
  container.remove();
  vi.resetAllMocks();
});
async function render(
  open: boolean,
  props: Partial<ComponentProps<typeof FolderBrowser>> = {},
) {
  await act(async () =>
    root.render(
      <FolderBrowser
        open={open}
        setOpen={() => {}}
        addProject={async () => {}}
        selectProject={() => {}}
        {...props}
      />,
    ),
  );
}
it("shows a listing failure without enabling Add, then recovers on reopening", async () => {
  vi.mocked(listDirectories)
    .mockRejectedValueOnce(new Error("Permission denied"))
    .mockResolvedValueOnce(home);
  document.body.append(container);
  root = createRoot(container);
  await render(true);
  expect(document.querySelector('[role="alert"]')?.textContent).toBe(
    "Permission denied",
  );
  expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  const addButton = [...document.querySelectorAll("button")].find((button) =>
    button.textContent?.startsWith("Add "),
  );
  expect(addButton?.disabled).toBe(true);
  await render(false);
  await render(true);
  expect(document.querySelector('[role="alert"]')).toBeNull();
  expect(
    document.querySelector('[cmdk-item][data-value="/home/me/repo"]'),
  ).not.toBeNull();
});
