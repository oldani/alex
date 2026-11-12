import { PluginError } from "@earendil-works/chord";
/** Project and host-folder failures; the public code and safe details cross Chord links. */
export class ProjectError extends PluginError {
  constructor(
    readonly kind:
      | "bad_path"
      | "folder_not_found"
      | "permission_denied"
      | "not_a_folder"
      | "exists"
      | "not_found"
      | "missing"
      | "not_git"
      | "git_unavailable",
    message: string,
    /** The existing project, for `exists`. */
    readonly projectId?: string,
  ) {
    super(
      kind === "exists"
        ? "project_exists"
        : kind === "not_found" || kind === "missing"
          ? "project_not_found"
          : kind,
      message,
      projectId ? { projectId } : undefined,
    );
  }
}
