import { useEffect } from "react";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import {
  type Replica,
  useReplicaState,
} from "@/features/conversations/use-conversation";
import {
  type DraftSync,
  dirty,
  initialSync,
  receive,
  saved,
} from "./draft-sync";
import { composerKeys, NEW_DRAFT, readComposerText } from "./composer-text";

const SAVE_AFTER_MS = 500;
/** Each conversation's sync state, kept with its composer text for the page's life. */
const syncs = new Map<string, DraftSync>();
const syncOf = (id: string) => syncs.get(id) ?? initialSync;
const listeners = new Set<() => void>();
function setSync(id: string, sync: DraftSync) {
  syncs.set(id, sync);
  for (const listener of [...listeners]) listener();
}

/** After a send: the composer is empty and the worker clears the server's draft, so there is nothing to save. */
export function sentDraft(id: string) {
  setSync(id, saved(syncOf(id), ""));
}

/**
 * Whether every composer text is empty or saved as its conversation's server draft. The new-conversation text is never
 * saved, so it must be empty.
 */
export function draftsSaved() {
  return composerKeys().every((key) => {
    const text = readComposerText(key);
    return key === NEW_DRAFT ? !text.trim() : !dirty(syncOf(key), text);
  });
}

/** Calls `listener` when a draft is saved or adopted. */
export function subscribeDrafts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
/**
 * Keeps the composer's text and the conversation's server draft (`Chat.draft`) together by revision: a newer server
 * revision (another device's typing) fills the composer unless it has unsaved edits, and typing saves, debounced.
 * Sending clears the server's draft (the worker does, with the send).
 */
export function useServerDraft(
  id: string | undefined,
  replica: Replica | undefined,
  text: string,
  setText: (value: string) => void,
) {
  const server = useReplicaState(replica, (s) => s.draft);
  const live = useReplicaState(replica, (s) => s.state?.kind === "live");
  useEffect(() => {
    if (!id || !server) return;
    const { sync, adopt } = receive(syncOf(id), server, text);
    setSync(id, sync);
    if (adopt !== undefined) setText(adopt);
  }, [id, server, text, setText]);
  useEffect(() => {
    if (!id || !replica || !live || !dirty(syncOf(id), text)) return;
    const timer = setTimeout(() => {
      const chat = replica.chat;
      if (chat.variant !== "owner") return;
      setSync(id, saved(syncOf(id), text));
      // A lost save is retried by the next keystroke; the local text stays either way.
      void chat.saveDraft({ text }, BACKGROUND_CONTEXT).catch(() => {});
    }, SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [id, replica, live, text]);
}
