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

const SAVE_AFTER_MS = 500;
/** Each conversation's sync state, kept with its composer text for the page's life. */
const syncs = new Map<string, DraftSync>();
const syncOf = (id: string) => syncs.get(id) ?? initialSync;

/** After a send: the composer is empty and the worker clears the server's draft, so there is nothing to save. */
export function sentDraft(id: string) {
  syncs.set(id, saved(syncOf(id), ""));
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
    syncs.set(id, sync);
    if (adopt !== undefined) setText(adopt);
  }, [id, server, text, setText]);
  useEffect(() => {
    if (!id || !replica || !live || !dirty(syncOf(id), text)) return;
    const timer = setTimeout(() => {
      const chat = replica.chat;
      if (chat.variant !== "owner") return;
      syncs.set(id, saved(syncOf(id), text));
      // A lost save is retried by the next keystroke; the local text stays either way.
      void chat.saveDraft({ text }, BACKGROUND_CONTEXT).catch(() => {});
    }, SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [id, replica, live, text]);
}
