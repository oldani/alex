export type ApiErrorCode =
  | "forbidden_host"
  | "forbidden_origin"
  | "bad_request"
  | "not_found"
  | "internal";
export type ApiError = { code: ApiErrorCode; message: string };
