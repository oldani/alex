import { useEffect, useRef } from "react";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import {
  type Replica,
  useReplicaState,
} from "@/features/conversations/use-conversation";

const SAVE_AFTER_MS = 500;
/** Texts this page saved or sent, per conversation: the server echoing them back never refills the composer. */
const authored = new Map<string, Set<string>>();
const authoredIn = (id: string) => {
  let texts = authored.get(id);
  if (!texts) {
    texts = new Set();
    authored.set(id, texts);
  }
  return texts;
};
/** Marks `text` as this page's: sending it must not bring it back from the server's draft before it clears. */
export function markAuthored(id: string, text: string) {
  authoredIn(id).add(text);
}

/**
 * Keeps the composer's text and the conversation's server draft (`Chat.draft`) together: the composer starts from
 * the server's draft when its own text is empty (a draft typed on another device), and typing saves it, debounced.
 * Sending clears it on the server (the worker does, with the send).
 */
export function useServerDraft(
  id: string | undefined,
  replica: Replica | undefined,
  text: string,
  setText: (value: string) => void,
) {
  const server = useReplicaState(replica, (s) => s.draft);
  const live = useReplicaState(replica, (s) => s.state?.kind === "live");
  const saved = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!id || !server?.text || text) return;
    const texts = authoredIn(id);
    if (texts.has(server.text)) return;
    texts.add(server.text);
    saved.current = server.text;
    setText(server.text);
  }, [id, server, text, setText]);
  useEffect(() => {
    if (!id || !replica || !live) return;
    // Nothing typed since the last save (or adoption), or the server has it already.
    if (text === saved.current || (saved.current === undefined && !text))
      return;
    if (text === (server?.text ?? "")) {
      saved.current = text;
      return;
    }
    const timer = setTimeout(() => {
      const chat = replica.chat;
      if (chat.variant !== "owner") return;
      saved.current = text;
      authoredIn(id).add(text);
      // A lost save is retried by the next keystroke; the local text stays either way.
      void chat
        .saveDraft({ text }, BACKGROUND_CONTEXT)
        .catch(() => (saved.current = undefined));
    }, SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [id, replica, live, text, server]);
}
