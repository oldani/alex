import type { ApiError, ApiErrorCode } from "@alex/protocol";
import { AgentError } from "../agent/errors.js";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly projectId?: string,
  ) {
    super(message);
  }
}

const agentErrors = {
  invalid_id: { status: 400, code: "bad_request" },
  not_found: { status: 404, code: "not_found" },
  unavailable: { status: 503, code: "internal" },
} as const satisfies Record<
  AgentError["kind"],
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
      error: {
        code: error.code,
        message: error.message,
        ...(error.projectId ? { projectId: error.projectId } : {}),
      },
      expected: true,
    };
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
