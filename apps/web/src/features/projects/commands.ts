import { Projects } from "../../../../backend/plugins/projects/contract";
import { ProjectFiles } from "@plugins/files/contract";
import {
  BACKGROUND_CONTEXT,
  withAbortSignal,
} from "@earendil-works/chord/context";
import { withContract } from "@/lib/chord";
export const addProject = (path: string) =>
  withContract(Projects, {}, (ref) => ref.add({ path }, BACKGROUND_CONTEXT));
export const renameProject = (id: string, name: string) =>
  withContract(Projects, {}, (ref) =>
    ref.rename({ id, name }, BACKGROUND_CONTEXT),
  );
export const removeProject = async (id: string) => {
  await withContract(Projects, {}, (ref) =>
    ref.remove({ id }, BACKGROUND_CONTEXT),
  );
};
export const listDirectories = (
  path: string | undefined,
  signal: AbortSignal,
) =>
  withContract(Projects, {}, (ref) =>
    ref.directories(
      path ? { path } : {},
      withAbortSignal(signal, BACKGROUND_CONTEXT),
    ),
  );
export const projectBranches = (id: string, signal: AbortSignal) =>
  withContract(Projects, {}, (ref) =>
    ref.branches({ id }, withAbortSignal(signal, BACKGROUND_CONTEXT)),
  );
/** Checks out git branch `name` in project `id`'s checkout; the server refuses while a conversation works in it. */
export const switchBranch = (id: string, name: string) =>
  withContract(ProjectFiles, { project: id, watch: false }, (ref) =>
    ref.switchBranch({ name }, BACKGROUND_CONTEXT),
  );
