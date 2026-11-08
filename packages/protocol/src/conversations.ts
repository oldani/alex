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
export type UpdateConversationBody = {
  model?: ModelSelection;
  thinking?: ThinkingLevel;
  title?: string;
  settled?: boolean;
};
type ConversationDetails = ConversationSummary & {
  cwd: string;
  projectMissing: boolean;
  model?: ModelSelection;
  thinking: ThinkingLevel;
};
export type ConversationMeta = {
  [K in keyof ConversationDetails]: ConversationDetails[K];
};
export type EntriesQuery = {
  before?: string;
  after?: string;
  limit?: number;
};
