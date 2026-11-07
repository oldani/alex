export type ApiErrorCode =
  | "forbidden_host"
  | "forbidden_origin"
  | "bad_request"
  | "not_found"
  | "internal"
  | "invalid_key"
  | "provider_unreachable"
  | "provider_not_found"
  | "login_not_found"
  | "prompt_not_found"
  | "project_exists"
  | "project_not_found"
  | "project_missing"
  | "not_a_folder"
  | "not_git"
  | "permission_denied";
export type ApiError = {
  code: ApiErrorCode;
  message: string;
  projectId?: string;
};
