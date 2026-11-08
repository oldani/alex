import type {
  ConversationId,
  EntryId,
  SubmissionId,
} from "@earendil-works/pi-durable";
import { AgentError } from "./errors.js";

/**
 * Durable 1.5.0 exposes numeric brands but no public ID decoder. JSON keeps these as numbers inside
 * views/entries; Alex routes and command replies use strings.
 */
export function decodeId<I extends ConversationId | EntryId | SubmissionId>(
  value: string,
): I {
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new AgentError("invalid_id", "Invalid ID");
  return Number(value) as I;
}
