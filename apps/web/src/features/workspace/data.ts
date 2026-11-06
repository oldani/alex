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
    branch: string | null;
    model: Model;
    thinking: ThinkingLevel;
  }): Promise<string>;
  stop(threadId: string): Promise<void>;
}
export const models = ["Sonnet 4.5", "GPT-5", "Opus 4.1"] as const;
export type Model = (typeof models)[number];
export const defaultModel: Model = "Sonnet 4.5";
export const thinkingLevels = ["Off", "Low", "Medium", "High"] as const;
export type ThinkingLevel = (typeof thinkingLevels)[number];
export const defaultThinking: ThinkingLevel = "Medium";

/** Returns the item after `current`, wrapping around. */
export function cycle<T>(list: readonly [T, ...T[]], current: T): T {
  return list[(list.indexOf(current) + 1) % list.length] ?? list[0];
}
