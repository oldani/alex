export type ConversationStatus = "working" | "waiting" | "settled";
export type ConversationSummary = {
  id: string;
  title: string;
  projectId: string | null;
  status: ConversationStatus;
  createdAt: number;
  updatedAt: number;
};
export type ConversationMeta = {
  title: string;
  projectId: string | null;
  scratch: boolean;
  settled: boolean;
  deletedAt: number | null;
  createdAt: number;
};
