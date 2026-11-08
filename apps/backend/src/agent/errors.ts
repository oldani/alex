/** Agent failures, free of transport details; HTTP and socket code map them in `http/errors.ts`. */
export class AgentError extends Error {
  constructor(
    readonly kind:
      | "invalid_id"
      | "not_found"
      | "unavailable"
      | "busy"
      | "idle"
      | "deleted"
      | "model_unavailable"
      | "project_missing",
    message: string,
  ) {
    super(message);
    this.name = "AgentError";
  }
}
