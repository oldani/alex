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
const click = (label: string) =>
  act(async () => {
    const el = [...container.querySelectorAll("button")].find(
      (b) => b.getAttribute("aria-label") === label || b.textContent === label,
    );
    if (!el) throw new Error(`Button not found: ${label}`);
    el.click();
  });

it("lists projects and removes one, or every missing one, in one tap", async () => {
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
  expect(container.textContent).toContain("Folder not found");

  await click("Remove alex");
  expect(removeProject).toHaveBeenCalledExactlyOnceWith("alex");

  removeProject.mockClear();
  await click("Remove all missing (2)");
  expect(removeProject.mock.calls).toEqual([["gone"], ["lost"]]);
});
