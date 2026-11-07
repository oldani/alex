import type { ApiError, ApiErrorCode } from "@alex/protocol";
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
  ) {
    super(message);
  }
  get body(): { error: ApiError } {
    return { error: { code: this.code, message: this.message } };
  }
}
