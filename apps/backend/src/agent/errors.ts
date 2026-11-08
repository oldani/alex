import { ConversationBusy, SessionFailed } from "@earendil-works/pi-durable";

/** Agent failures, free of transport details; HTTP and socket code map them in `http/errors.ts`. */
export class AgentError extends Error {
  constructor(
    readonly kind:
      | "invalid_id"
      | "not_found"
      | "unavailable"
      | "busy"
      | "deleted"
      | "model_unavailable"
      | "project_missing",
    message: string,
  ) {
    super(message);
  }
}

/** The one translation of durable's errors, so transport code needn't import durable. */
export function asAgentError(error: unknown): AgentError | undefined {
  if (error instanceof AgentError) return error;
  if (error instanceof ConversationBusy)
    return new AgentError("busy", "Conversation is working");
  if (error instanceof SessionFailed)
    return new AgentError("unavailable", "Agent storage is unavailable");
  return undefined;
}
