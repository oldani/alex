// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { Project } from "@plugins/projects/contract";
import type { ProjectsData } from "@/features/projects/use-projects";
import { ProjectSettings } from "./project-settings";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const project = (id: string, missing = false): Project => ({
  id,
  name: id,
  path: `/home/me/${id}`,
  displayPath: `~/${id}`,
  kind: "git",
  missing,
  lastUsedAt: null,
});
const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;
afterEach(async () => {
  await act(async () => root?.unmount());
  container.remove();
});
const button = (label: string) =>
  [...document.querySelectorAll("button")].find(
    (el) => el.getAttribute("aria-label") === label || el.textContent === label,
  );
const click = (el: HTMLElement | undefined) =>
  act(async () => {
    if (!el) throw new Error("Button not found");
    el.click();
  });

it("lists projects, and removes one or every missing one only after confirming", async () => {
  const removeProject = vi.fn();
  const projects = {
    projects: [project("alex"), project("gone", true), project("lost", true)],
    projectsLoading: false,
    projectsError: "",
    removeProject,
  } as unknown as ProjectsData;
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      <ProjectSettings projects={projects} onAddProject={() => {}} />,
    ),
  );
  const items = [...container.querySelectorAll("li")];
  expect(items.map((li) => li.querySelector("h3")?.textContent)).toEqual([
    "alex",
    "gone",
    "lost",
  ]);
  expect(items[1]?.textContent).toContain("Folder not found");

  await click(button("Remove alex"));
  await click(button("Cancel"));
  expect(removeProject).not.toHaveBeenCalled();

  await click(button("Remove alex"));
  expect(document.body.textContent).toContain("Remove alex?");
  await click(button("Remove project"));
  expect(removeProject).toHaveBeenCalledExactlyOnceWith("alex");

  removeProject.mockClear();
  await click(button("Remove all missing (2)"));
  expect(document.body.textContent).toContain("Remove 2 missing projects?");
  await click(button("Remove projects"));
  expect(removeProject.mock.calls).toEqual([["gone"], ["lost"]]);
});
