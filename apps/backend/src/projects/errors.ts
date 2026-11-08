/** Project and host-folder failures, mapped to the wire by `http/errors.ts`. */
export class ProjectError extends Error {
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
    super(message);
  }
}
