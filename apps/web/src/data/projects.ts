import type { ProjectId } from "@alex/app/v1";
import { Projects } from "@plugins/projects/contract";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, ready, type Chord } from "./chord";

export type ProjectsData = ReturnType<typeof chordProjects>;

export function chordProjects(chord: Chord) {
  const held = contract(chord, Projects, () => ({}));
  const ref = () => ready(held.ref);
  return {
    projects: createLive(() => held.ref()?.projects),
    add: async (path: string) => (await ref()).add({ path }, context()),
    rename: async (id: ProjectId, name: string) =>
      (await ref()).rename({ id, name }, context()),
    remove: async (id: ProjectId) => (await ref()).remove({ id }, context()),
    touch: async (id: ProjectId) => (await ref()).touch({ id }, context()),
    branches: async (id: ProjectId, signal?: AbortSignal) =>
      (await ref()).branches({ id }, context(signal)),
    directories: async (path: string | undefined, signal?: AbortSignal) =>
      (await ref()).directories(
        path === undefined ? {} : { path },
        context(signal),
      ),
  };
}
