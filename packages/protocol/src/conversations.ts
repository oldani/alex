import type { ModelSelection, ThinkingLevel } from "./providers.js";
export type ConversationStatus = "working" | "waiting" | "settled";
export type ConversationSummary = {
  id: string;
  title: string;
  projectId: string | null;
  status: ConversationStatus;
  createdAt: number;
  updatedAt: number;
};
/**
 * Alex's per-conversation document, mounted in the `conversation` topic's view at
 * `docs["alex.conversation"]` next to durable's own documents.
 */
export type AlexConversationDoc = {
  title: string;
  titleSource: "auto" | "user";
  projectId: string | null;
  scratch: boolean;
  settled: boolean;
  deletedAt: number | null;
  createdAt: number;
  /** The creating request, for retries after a restart. */
  requestId?: string;
  titleAttempted?: boolean;
};
export type UserContent =
  | string
  | (
      | { type: "text"; text: string }
      | { type: "image"; data: string; mimeType: string }
    )[];
export type CreateConversationBody = {
  requestId: string;
  projectId: string | null;
  model: ModelSelection;
  thinking: ThinkingLevel;
  content: UserContent;
};
export type SubmitBody = {
  requestId: string;
  content: UserContent;
  mode: "steer" | "followUp";
};
export type ConfigureBody = {
  model?: ModelSelection;
  thinking?: ThinkingLevel;
};
type Flat<T> = { [K in keyof T]: T[K] };
export type UpdateConversationBody = Flat<
  ConfigureBody & { title?: string; settled?: boolean }
>;
type ConversationDetails = ConversationSummary & {
  cwd: string;
  projectMissing: boolean;
  model?: ModelSelection;
  thinking: ThinkingLevel;
};
export type ConversationMeta = Flat<ConversationDetails>;
/** A page of entries between inclusive ID bounds, as durable's `EntryQuery`. */
export type EntriesQuery = {
  min?: string;
  max?: string;
  /** Default descending (newest first). */
  order?: "ascending" | "descending";
  limit?: number;
};
