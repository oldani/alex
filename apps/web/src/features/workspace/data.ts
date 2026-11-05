export type Project = { id: string; name: string; path: string };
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
export type Directory = { name: string; path: string };
export type WorkspaceSnapshot = {
  threads: Thread[];
  projects: Project[];
  loaded: boolean;
};

// The only data boundary used by the UI. A backend adapter can replace the mock.
export interface WorkspaceData {
  subscribe(listener: () => void): () => void;
  getSnapshot(): WorkspaceSnapshot;
  load(): Promise<void>;
  listThreads(): Promise<Thread[]>;
  listProjects(): Promise<Project[]>;
  addProject(path: string): Promise<Project>;
  setThreadProject(input: {
    threadId: string;
    projectId: string | null;
  }): Promise<void>;
  setThreadStatus(input: {
    threadId: string;
    status: "waiting" | "settled";
  }): Promise<void>;
  listDirectory(path: string): Promise<Directory[]>;
  listBranches(projectId: string): Promise<string[]>;
  send(input: {
    threadId: string | null;
    projectId: string | null;
    text: string;
    attachments: string[];
    model: string;
    thinking: string;
  }): Promise<string>;
  stop(threadId: string): Promise<void>;
}
export const models = ["Sonnet 4.5", "GPT-5", "Opus 4.1"];
export const thinkingLevels = ["Off", "Low", "Medium", "High"];
