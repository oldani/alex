// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Project } from "@plugins/projects/contract";
import type { ProjectsData } from "@/features/projects/use-projects";
import { SettingsNavContext } from "@/features/settings/navigation";
import { useUndo } from "@/features/settings/use-undo";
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
let root: ReturnType<typeof createRoot> | undefined;
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  container.remove();
  vi.useRealTimers();
});
const button = (label: string) =>
  [...container.querySelectorAll("button")].find(
    (el) => el.getAttribute("aria-label") === label || el.textContent === label,
  );
const click = (label: string) =>
  act(async () => {
    const el = button(label);
    if (!el) throw new Error(`Button not found: ${label}`);
    el.click();
  });
const removeButtons = () =>
  [...container.querySelectorAll("button")]
    .map((el) => el.getAttribute("aria-label"))
    .filter((label) => label?.startsWith("Remove "));

/** Settings' undo window around the page, as the settings stack provides it. */
function WithUndo({ projects }: { projects: ProjectsData }) {
  const undo = useUndo();
  const nav = {
    push() {},
    pop() {},
    replace() {},
    defer: undo.defer,
    hidden: undo.hidden,
  };
  return (
    <SettingsNavContext value={nav}>
      <ProjectSettings projects={projects} onAddProject={() => {}} />
      {undo.pending && (
        <button type="button" onClick={undo.undo}>
          Undo
        </button>
      )}
    </SettingsNavContext>
  );
}

async function render() {
  const removeProject = vi.fn();
  const projects = {
    projects: [project("alex"), project("gone", true), project("lost", true)],
    projectsLoading: false,
    projectsError: "",
    removeProject,
  } as unknown as ProjectsData;
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root?.render(<WithUndo projects={projects} />));
  return removeProject;
}

it("removes a project in one tap, and undo brings it back before it commits", async () => {
  const removeProject = await render();
  expect(container.textContent).toContain("Folder not found");
  expect(removeButtons()).toEqual([
    "Remove alex",
    "Remove gone",
    "Remove lost",
  ]);

  await click("Remove alex");
  expect(removeButtons()).toEqual(["Remove gone", "Remove lost"]);
  await click("Undo");
  await act(async () => vi.advanceTimersByTime(5000));
  expect(removeProject).not.toHaveBeenCalled();
  expect(removeButtons()).toContain("Remove alex");

  await click("Remove alex");
  await act(async () => vi.advanceTimersByTime(5000));
  expect(removeProject).toHaveBeenCalledExactlyOnceWith("alex");
});

it("removes every missing project at once, committing when settings close", async () => {
  const removeProject = await render();
  await click("Remove all missing (2)");
  expect(removeButtons()).toEqual(["Remove alex"]);
  expect(removeProject).not.toHaveBeenCalled();

  await act(async () => root?.unmount());
  root = undefined;
  expect(removeProject.mock.calls).toEqual([["gone"], ["lost"]]);
});
