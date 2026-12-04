import type { ChatDraft } from "@plugins/chat/contract";
import { createEffect } from "solid-js";

const SAVE_AFTER_MS = 500;

/** The newest server revision seen or written, and the text last saved or adopted: typing differs from it. */
export type DraftSync = { acknowledged: number; base: string };

/** What a server draft revision does to the composer: adopt it, unless the composer has unsaved edits. */
export function receiveDraft(
  sync: DraftSync,
  server: ChatDraft,
  composer: string,
): { sync: DraftSync; adopt?: string } {
  if (server.updatedAt <= sync.acknowledged) return { sync };
  if (composer !== sync.base && composer !== server.text)
    return { sync: { ...sync, acknowledged: server.updatedAt } };
  return {
    sync: { acknowledged: server.updatedAt, base: server.text },
    ...(composer === server.text ? {} : { adopt: server.text }),
  };
}

/**
 * Keeps the composer and the server's draft in step while `live`: another device's typing fills the composer unless it
 * has unsaved edits, and the composer's text is saved `SAVE_AFTER_MS` after the owner stops typing.
 */
export function syncDraft(
  entry: {
    text(): string;
    current(): string;
    set(value: string): void;
    sync: DraftSync;
  },
  chat: {
    draft(): ChatDraft | undefined;
    saveDraft(text: string): Promise<unknown>;
  },
  live: () => boolean,
) {
  createEffect(chat.draft, (server) => {
    if (!server) return;
    const result = receiveDraft(entry.sync, server, entry.current());
    entry.sync = result.sync;
    if (result.adopt !== undefined) entry.set(result.adopt);
  });
  createEffect(
    () => ({ value: entry.text(), on: live() }),
    ({ value, on }) => {
      if (!on || value === entry.sync.base) return;
      const timer = setTimeout(() => {
        entry.sync = { ...entry.sync, base: value };
        // A lost save is retried by the next keystroke; the text stays here either way.
        chat.saveDraft(value).catch(() => {});
      }, SAVE_AFTER_MS);
      return () => clearTimeout(timer);
    },
  );
}
