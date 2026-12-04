import type { Project } from "@plugins/projects/contract";
import { createMemo } from "solid-js";
import type { AppData } from "@/data/app-data";
import { createFolder } from "./folder";

/** Where the project choice lives: `?project=<id|none>` on the page. */
export type ProjectParam = {
  get(): string | undefined;
  set(value: string | null): void;
};

/** The project a new conversation starts in: the URL's, else the one used last; `null` for none. */
export function chosenProject(
  param: string | undefined,
  projects: readonly Project[] | undefined,
): Project | null | undefined {
  if (param === "none") return null;
  if (!projects) return undefined;
  if (param) return projects.find((p) => p.id === param) ?? null;
  return (
    projects
      .filter((p) => !p.missing)
      .toSorted((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0))[0] ?? null
  );
}

/** The project chosen for a new conversation, and its checkout, unwatched: the composer reads its branch, and Files and Changes show it on `/`. */
export function createProjectChoice(data: AppData, param: ProjectParam) {
  const project = createMemo(() =>
    chosenProject(param.get(), data.projects.projects()),
  );
  return {
    project,
    select: (id: string | null) => param.set(id ?? "none"),
    folder: createFolder(data, () => {
      const p = project();
      return p && !p.missing ? { project: p.id } : undefined;
    }),
  };
}
