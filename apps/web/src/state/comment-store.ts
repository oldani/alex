import type { ReviewComment } from "@plugins/chat/contract";
import {
  action,
  createOptimistic,
  createRoot,
  createSignal,
  until,
} from "solid-js";
import type { Conversation } from "@/data/chat";
import { errorText } from "@/lib/errors";

/** Comments on lines of the folder's files and diffs, which the next message carries. */
export type CommentStore = {
  comments: () => readonly ReviewComment[];
  /** Why the last change failed; it was rolled back. */
  error: () => string;
  add(comment: ReviewComment): void;
  update(id: string, text: string): void;
  remove(id: string): void;
};

type Edit =
  | { kind: "add"; comment: ReviewComment }
  | { kind: "update"; id: string; text: string }
  | { kind: "remove"; id: string };

export function applyEdit(
  comments: readonly ReviewComment[],
  edit: Edit,
): readonly ReviewComment[] {
  switch (edit.kind) {
    case "add":
      return [
        ...comments.filter((c) => c.id !== edit.comment.id),
        edit.comment,
      ];
    case "update":
      return comments.map((c) =>
        c.id === edit.id ? { ...c, text: edit.text } : c,
      );
    case "remove":
      return comments.filter((c) => c.id !== edit.id);
  }
}

const landed = (comments: readonly ReviewComment[], edit: Edit) => {
  switch (edit.kind) {
    case "add":
      return comments.some((c) => c.id === edit.comment.id);
    case "update":
      return comments.some((c) => c.id === edit.id && c.text === edit.text);
    case "remove":
      return !comments.some((c) => c.id === edit.id);
  }
};

/**
 * A conversation's comments, stored in its worker and shared by every device. An edit shows at once and stays until
 * the worker's own list says it; a refused one rolls back and says why.
 */
export function createConversationComments(chat: Conversation): CommentStore {
  const saved = (): readonly ReviewComment[] => chat.comments()?.comments ?? [];
  const [comments, setComments] =
    createOptimistic<readonly ReviewComment[]>(saved);
  const [error, setError] = createSignal("", { ownedWrite: true });
  const change = action(function* (edit: Edit, call: () => Promise<unknown>) {
    setError("");
    setComments((list) => applyEdit(list, edit));
    try {
      yield call();
      yield until(() => landed(saved(), edit), { timeout: 10_000 }).catch(
        () => {},
      );
    } catch (reason) {
      setError(errorText(reason));
    }
  });
  return {
    comments,
    error,
    add: (comment) =>
      void change({ kind: "add", comment }, () => chat.addComment(comment)),
    update: (id, text) =>
      void change({ kind: "update", id, text }, () =>
        chat.updateComment(id, text),
      ),
    remove: (id) =>
      void change({ kind: "remove", id }, () => chat.removeComment(id)),
  };
}

const MAX = 200;

/** A project preview's comments, one list per project, kept in page memory until the first message carries them. */
export function createPreviewComments() {
  const lists = new Map<
    string,
    ReturnType<typeof createSignal<readonly ReviewComment[]>>
  >();
  const list = (project: string) => {
    let entry = lists.get(project);
    if (!entry)
      lists.set(
        project,
        (entry = createRoot(() =>
          createSignal<readonly ReviewComment[]>([], { ownedWrite: true }),
        )),
      );
    return entry;
  };
  return {
    of(project: string): CommentStore {
      const [comments, setComments] = list(project);
      const change = (edit: Edit) =>
        setComments((value) => applyEdit(value, edit).slice(0, MAX));
      return {
        comments,
        error: () => "",
        add: (comment) => change({ kind: "add", comment }),
        update: (id, text) => change({ kind: "update", id, text }),
        remove: (id) => change({ kind: "remove", id }),
      };
    },
    /** Removes what a first message carried, each only while unchanged: later additions and edits stay. */
    removeSent(project: string, sent: readonly ReviewComment[]) {
      const texts = new Map(sent.map((c) => [c.id, c.text]));
      list(project)[1]((value) =>
        value.filter((c) => texts.get(c.id) !== c.text),
      );
    },
  };
}
