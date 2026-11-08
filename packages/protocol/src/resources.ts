/** One `@` completion. Directories end with `/`. */
export type FileSuggestion = { path: string; kind: "file" | "directory" };
export type FileSearchResult = {
  items: FileSuggestion[];
  /** More matched than returned, or the folder was too large to list in full. */
  truncated: boolean;
};
/** What a conversation (or a new one in a project) loads, resolved now. */
export type Resources = {
  contextFiles: {
    path: string;
    displayPath: string;
    scope: "global" | "project";
    bytes: number;
  }[];
  skills: {
    name: string;
    description: string;
    path: string;
    scope: "global" | "project";
    modelInvocable: boolean;
  }[];
  templates: {
    name: string;
    description: string;
    argumentHint?: string;
    scope: "global" | "project";
  }[];
  /** Malformed files, name collisions, … */
  diagnostics: { path: string; message: string }[];
};
/** Where resources come from: a conversation, a project before one exists, or neither (global only). */
export type ResourceSource =
  | { conversationId: string }
  | { projectId: string }
  | Record<string, never>;
export type ExpandCommandBody = {
  projectId?: string;
  conversationId?: string;
  text: string;
};
export type ExpandCommandResult = { text: string };
