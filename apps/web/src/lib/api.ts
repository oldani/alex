import {
  compile,
  obj,
  oneOf,
  opt,
  str,
  type Static,
} from "@earendil-works/pi-schema";
import type { Equals, ApiError as WireError } from "@alex/protocol";

export const errorSchema = obj({
  code: oneOf([
    "forbidden_host",
    "forbidden_origin",
    "bad_request",
    "not_found",
    "conversation_not_found",
    "conversation_busy",
    "conversation_deleted",
    "model_unavailable",
    "internal",
    "invalid_key",
    "provider_unreachable",
    "provider_not_found",
    "login_not_found",
    "prompt_not_found",
    "project_exists",
    "project_not_found",
    "project_missing",
    "not_a_folder",
    "not_git",
    "permission_denied",
    "unknown_command",
  ]),
  message: str(),
  projectId: opt(str()),
});
// Fails to compile when the schema and the protocol type drift apart.
true satisfies Equals<Static<typeof errorSchema>, WireError>;
const errorResponse = compile(obj({ error: errorSchema }));
export class ApiError extends Error {
  readonly code: WireError["code"];
  readonly projectId: string | undefined;
  constructor(
    error: WireError,
    readonly status: number,
  ) {
    super(error.message);
    this.name = "ApiError";
    this.code = error.code;
    this.projectId = error.projectId;
  }
}
export async function api<T>(
  method: string,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: "same-origin",
      ...(signal ? { signal } : {}),
      ...(body !== undefined
        ? {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : {}),
    });
  } catch (cause) {
    if (signal?.aborted) throw cause;
    throw new Error("Can't reach Alex on your computer", { cause });
  }
  if (response.status === 204 && response.ok) return undefined as T;
  const value: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    if (errorResponse.check(value))
      throw new ApiError(value.error, response.status);
    throw new ApiError(
      { code: "internal", message: "Unexpected response from Alex" },
      response.status,
    );
  }
  // Route-specific response types are owned by the caller.
  return value as T;
}
/** A user-facing message for any thrown value. */
export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Try again.";
