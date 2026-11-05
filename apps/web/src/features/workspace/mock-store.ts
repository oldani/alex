import type {
  ChatMessage,
  Project,
  Thread,
  WorkspaceData,
  WorkspaceSnapshot,
} from "./data";
import {
  directoryExists,
  normalizePath,
  readDirectory,
} from "./mock-file-system";

const reply =
  "I’ve prepared a focused response for this request. Review the next step, continue the conversation, or settle this thread when you’re finished. This is a simulated response; no files were changed.";
const seeds: {
  id: string;
  title: string;
  projectId: string | null;
  status: Thread["status"];
  prompt: string;
}[] = [
  {
    id: "1",
    title: "Add keyboard navigation",
    projectId: "alex",
    status: "waiting",
    prompt:
      "Add keyboard navigation to the command menu. Support arrow keys, Enter, and Escape.",
  },
  {
    id: "5",
    title: "Polish the settings panel",
    projectId: "studio",
    status: "waiting",
    prompt:
      "Improve the spacing and keyboard focus states in the settings panel.",
  },
  {
    id: "7",
    title: "Plan a local-first notes app",
    projectId: null,
    status: "waiting",
    prompt:
      "Help me sketch a local-first notes app before I create a repository.",
  },
  {
    id: "4",
    title: "Handle expired access tokens",
    projectId: "relay-api",
    status: "working",
    prompt: "Handle expired access tokens without losing the current request.",
  },
  {
    id: "2",
    title: "Fix the empty project state",
    projectId: "alex",
    status: "settled",
    prompt: "Make the empty project state more helpful for first-time users.",
  },
  {
    id: "6",
    title: "Add request validation",
    projectId: "relay-api",
    status: "settled",
    prompt: "Validate incoming requests at the API boundary.",
  },
  {
    id: "3",
    title: "Explore the codebase",
    projectId: "studio",
    status: "settled",
    prompt: "Give me a quick overview of this repository.",
  },
];

export function createMockWorkspace(): WorkspaceData {
  let snapshot: WorkspaceSnapshot = {
    loaded: false,
    projects: ["alex", "studio", "relay-api"].map((name) => ({
      id: name,
      name,
      path: "~/Documents/repos/" + name,
    })),
    threads: seeds.map(({ prompt, ...thread }) => ({
      ...thread,
      messages: [
        {
          id: thread.id + "-user",
          role: "user",
          text: prompt,
          attachments: [],
        },
        {
          id: thread.id + "-assistant",
          role: "assistant",
          text: reply,
          state: thread.status === "working" ? "streaming" : "complete",
        },
      ],
    })),
  };
  const listeners = new Set<() => void>();
  const timers = new Map<string, ReturnType<typeof setInterval>>();
  const wait = () =>
    new Promise<void>((resolve) =>
      setTimeout(
        resolve,
        new URLSearchParams(window.location.search).get("latency") === "0"
          ? 0
          : 100 + Math.random() * 200,
      ),
    );
  function publish(next: WorkspaceSnapshot) {
    snapshot = next;
    listeners.forEach((listener) => listener());
  }
  function updateThread(id: string, update: (thread: Thread) => Thread) {
    publish({
      ...snapshot,
      threads: snapshot.threads.map((thread) =>
        thread.id === id ? update(thread) : thread,
      ),
    });
  }
  function finish(id: string, state: "complete" | "stopped") {
    clearInterval(timers.get(id));
    timers.delete(id);
    updateThread(id, (thread) => ({
      ...thread,
      status: "waiting",
      messages: thread.messages.map((message) =>
        message.role === "assistant" && message.state === "streaming"
          ? { ...message, state }
          : message,
      ),
    }));
  }
  function stream(id: string) {
    const words = reply.split(" ");
    let count = 0;
    timers.set(
      id,
      setInterval(() => {
        count++;
        updateThread(id, (thread) => ({
          ...thread,
          messages: thread.messages.map((message) =>
            message.role === "assistant" && message.state === "streaming"
              ? { ...message, text: words.slice(0, count).join(" ") }
              : message,
          ),
        }));
        if (count >= words.length) finish(id, "complete");
      }, 1500 / words.length),
    );
  }
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    async load() {
      await wait();
      if (!snapshot.loaded) publish({ ...snapshot, loaded: true });
    },
    async listThreads() {
      await wait();
      return snapshot.threads;
    },
    async listProjects() {
      await wait();
      return snapshot.projects;
    },
    async listDirectory(path) {
      await wait();
      return readDirectory(path);
    },
    async listBranches(projectId) {
      await wait();
      return snapshot.projects.some((project) => project.id === projectId)
        ? ["main", "feat/keyboard-nav", "fix/empty-state"]
        : [];
    },
    async addProject(path) {
      await wait();
      const normalized = normalizePath(path);
      if (!directoryExists(normalized)) throw new Error("Folder not found.");
      if (snapshot.projects.some((project) => project.path === normalized))
        throw new Error("This project has already been added.");
      const project: Project = {
        id: crypto.randomUUID(),
        name: normalized === "~" ? "alex" : normalized.split("/").at(-1) || "/",
        path: normalized,
      };
      publish({ ...snapshot, projects: [...snapshot.projects, project] });
      return project;
    },
    async setThreadProject({ threadId, projectId }) {
      await wait();
      updateThread(threadId, (thread) => ({ ...thread, projectId }));
    },
    async setThreadStatus({ threadId, status }) {
      await wait();
      updateThread(threadId, (thread) =>
        thread.status === "working" ? thread : { ...thread, status },
      );
    },
    async send({ threadId, projectId, text, attachments }) {
      await wait();
      const id = threadId ?? crypto.randomUUID();
      const existing = snapshot.threads.find((thread) => thread.id === id);
      if (existing?.status === "working") return id;
      const messages: ChatMessage[] = [
        { id: crypto.randomUUID(), role: "user", text, attachments },
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text: "",
          state: "streaming",
        },
      ];
      if (existing)
        updateThread(id, (thread) => ({
          ...thread,
          status: "working",
          messages: [...thread.messages, ...messages],
        }));
      else
        publish({
          ...snapshot,
          threads: [
            {
              id,
              title: text.slice(0, 48),
              projectId,
              status: "working",
              messages,
            },
            ...snapshot.threads,
          ],
        });
      stream(id);
      return id;
    },
    async stop(threadId) {
      await wait();
      finish(threadId, "stopped");
    },
  };
}
export const workspaceData = createMockWorkspace();
