import type {
  DirectoryListing,
  Project,
  ProjectBranches,
} from "@plugins/projects/contract";
import { Projects } from "@plugins/projects/contract";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, ready, type Chord } from "./chord";

export type ProjectsData = {
  projects: () => readonly Project[] | undefined;
  add(path: string): Promise<Project>;
  rename(id: string, name: string): Promise<Project>;
  remove(id: string): Promise<unknown>;
  touch(id: string): Promise<unknown>;
  branches(id: string, signal?: AbortSignal): Promise<ProjectBranches>;
  directories(
    path: string | undefined,
    signal?: AbortSignal,
  ): Promise<DirectoryListing>;
};

export function chordProjects(chord: Chord): ProjectsData {
  const held = contract(chord, Projects, () => ({}));
  const ref = () => ready(held.ref);
  return {
    projects: createLive(() => held.ref()?.projects),
    add: async (path) => (await ref()).add({ path }, context()),
    rename: async (id, name) => (await ref()).rename({ id, name }, context()),
    remove: async (id) => (await ref()).remove({ id }, context()),
    touch: async (id) => (await ref()).touch({ id }, context()),
    branches: async (id, signal) =>
      (await ref()).branches({ id }, context(signal)),
    directories: async (path, signal) =>
      (await ref()).directories(
        path === undefined ? {} : { path },
        context(signal),
      ),
  };
}
