import type { ModelSelection, ThinkingLevel } from "@alex/protocol";
export type ThreadStatus = "waiting" | "working" | "settled";
export type ChatMessage =
  | { id: string; role: "user"; text: string; attachments: string[] }
  | {
      id: string;
      role: "assistant";
      text: string;
      state: "streaming" | "complete" | "stopped";
    };
export type Thread = {
  id: string;
  title: string;
  projectId: string | null;
  status: ThreadStatus;
  messages: ChatMessage[];
};
export type WorkspaceSnapshot = {
  threads: Thread[];
  loaded: boolean;
};

// The only data boundary used by the UI. A backend adapter can replace the mock.
export interface WorkspaceData {
  subscribe(listener: () => void): () => void;
  getSnapshot(): WorkspaceSnapshot;
  load(): Promise<void>;
  listThreads(): Promise<Thread[]>;
  setThreadStatus(input: {
    threadId: string;
    status: "waiting" | "settled";
  }): Promise<void>;
  send(input: {
    threadId: string | null;
    projectId: string | null;
    text: string;
    attachments: string[];
    model: ModelSelection;
    thinking: ThinkingLevel;
  }): Promise<string>;
  stop(threadId: string): Promise<void>;
}
