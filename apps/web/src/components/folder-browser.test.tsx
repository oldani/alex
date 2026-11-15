// @vitest-environment happy-dom
import { act, type ComponentProps } from "react";
import { PluginError } from "@alex/app/v1";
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
const repo: DirectoryListing = {
  ...home,
  path: "/home/me/repo",
  displayPath: "~/repo",
  parent: "/home/me",
  entries: [
    { name: "src", path: "/home/me/repo/src", hidden: false, isGitRoot: false },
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
async function click(selector: string) {
  const target = document.querySelector<HTMLElement>(selector);
  if (!target) throw new Error(`Missing ${selector}`);
  await act(async () => target.click());
}
it("loads immediately, reuses canonical listings until closed, then starts fresh", async () => {
  vi.mocked(listDirectories).mockImplementation(async (path) =>
    path === "/home/me/repo/" ? repo : home,
  );
  document.body.append(container);
  root = createRoot(container);
  await render(true);
  expect(listDirectories).toHaveBeenCalledTimes(1);
  await click('[cmdk-item][data-value="/home/me/repo"]');
  expect(listDirectories).toHaveBeenCalledTimes(2);
  expect(document.body.textContent).toContain("src");
  await click('button[aria-label="Go up one folder"]');
  expect(listDirectories).toHaveBeenCalledTimes(2);
  expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  await click('[cmdk-item][data-value="/home/me/repo"]');
  expect(listDirectories).toHaveBeenCalledTimes(2);
  expect(document.body.textContent).toContain("src");
  await render(false);
  await render(true);
  expect(listDirectories).toHaveBeenCalledTimes(3);
  expect(vi.mocked(listDirectories).mock.calls[2]?.[0]).toBeUndefined();
});

it("clears duplicate feedback on navigation and allows retrying a failed add", async () => {
  vi.mocked(listDirectories).mockImplementation(async (path) =>
    path === "/home/me/repo/" ? repo : home,
  );
  const addProject = vi
    .fn()
    .mockRejectedValueOnce(
      new PluginError("project_exists", "Already added", {
        projectId: "existing",
      }),
    )
    .mockRejectedValueOnce(new Error("Could not add project"))
    .mockResolvedValueOnce(undefined);
  const setOpen = vi.fn();
  document.body.append(container);
  root = createRoot(container);
  await render(true, { addProject, setOpen });
  const addButton = [...document.querySelectorAll("button")].find((button) =>
    button.textContent?.startsWith("Add "),
  );
  if (!addButton) throw new Error("Missing Add button");
  await act(async () => addButton.click());
  expect(document.querySelector('[role="alert"]')?.textContent).toContain(
    "Select existing project",
  );
  await click('[cmdk-item][data-value="/home/me/repo"]');
  expect(document.querySelector('[role="alert"]')).toBeNull();
  await act(async () => addButton.click());
  expect(document.querySelector('[role="alert"]')?.textContent).toBe(
    "Could not add project",
  );
  expect(addButton.disabled).toBe(false);
  await act(async () => addButton.click());
  expect(addProject).toHaveBeenLastCalledWith("/home/me/repo");
  expect(document.querySelector('[role="alert"]')).toBeNull();
  expect(setOpen).toHaveBeenCalledWith(false);
});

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
