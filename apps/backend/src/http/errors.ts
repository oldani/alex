import type { ApiError, ApiErrorCode } from "@alex/protocol";
import { AgentError } from "../agent/errors.js";
import { ProjectError } from "../projects/errors.js";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const agentErrors = {
  invalid_id: { status: 400, code: "bad_request" },
  not_found: { status: 404, code: "conversation_not_found" },
  busy: { status: 409, code: "conversation_busy" },
  idle: { status: 409, code: "conversation_busy" },
  deleted: { status: 410, code: "conversation_deleted" },
  model_unavailable: { status: 409, code: "model_unavailable" },
  project_missing: { status: 409, code: "project_missing" },
  unavailable: { status: 503, code: "internal" },
} as const satisfies Record<
  AgentError["kind"],
  { status: number; code: ApiErrorCode }
>;
const projectErrors = {
  bad_path: { status: 400, code: "bad_request" },
  folder_not_found: { status: 404, code: "not_found" },
  permission_denied: { status: 403, code: "permission_denied" },
  not_a_folder: { status: 422, code: "not_a_folder" },
  exists: { status: 409, code: "project_exists" },
  not_found: { status: 404, code: "project_not_found" },
  missing: { status: 409, code: "project_missing" },
  not_git: { status: 404, code: "not_git" },
  git_unavailable: { status: 503, code: "internal" },
} as const satisfies Record<
  ProjectError["kind"],
  { status: number; code: ApiErrorCode }
>;

/** The one mapping from thrown errors to the wire error shape. Unknown errors are `expected: false`. */
export function toApiError(error: unknown): {
  status: number;
  error: ApiError;
  expected: boolean;
} {
  if (error instanceof HttpError)
    return {
      status: error.status,
      error: { code: error.code, message: error.message },
      expected: true,
    };
  if (error instanceof ProjectError) {
    const { status, code } = projectErrors[error.kind];
    return {
      status,
      error: {
        code,
        message: error.message,
        ...(error.projectId ? { projectId: error.projectId } : {}),
      },
      expected: true,
    };
  }
  if (error instanceof AgentError) {
    const { status, code } = agentErrors[error.kind];
    return { status, error: { code, message: error.message }, expected: true };
  }
  // Fastify's own client errors (validation, body size, content type).
  if (
    error instanceof Error &&
    "statusCode" in error &&
    typeof error.statusCode === "number" &&
    error.statusCode >= 400 &&
    error.statusCode < 500
  ) {
    const code = error.statusCode === 404 ? "not_found" : "bad_request";
    return {
      status: error.statusCode,
      error: { code, message: error.message },
      expected: true,
    };
  }
  return {
    status: 500,
    error: { code: "internal", message: "Internal server error" },
    expected: false,
  };
}
