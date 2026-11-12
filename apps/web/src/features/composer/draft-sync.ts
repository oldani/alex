/**
 * The composer's draft against the server's (`Chat.draft`), by revision: the server's `updatedAt` is the revision.
 * A server revision newer than the one this page last acknowledged replaces the composer's text unless the composer
 * has unsaved edits; acknowledging is what the page does when it adopts a revision or its own save lands.
 */
export type DraftSync = {
  /** The newest server revision this page has seen or written. */
  readonly acknowledged: number;
  /** The text the page last saved or adopted; the composer is dirty when it differs. */
  readonly base: string;
};

export const initialSync: DraftSync = { acknowledged: 0, base: "" };

/** What to do with a server revision: adopt its text into the composer, or only acknowledge it. */
export function receive(
  sync: DraftSync,
  server: { text: string; updatedAt: number },
  composer: string,
): { sync: DraftSync; adopt?: string } {
  if (server.updatedAt <= sync.acknowledged) return { sync };
  const dirty = composer !== sync.base;
  // Unsaved local edits win; the next save makes them the server's newest revision.
  if (dirty && composer !== server.text)
    return { sync: { ...sync, acknowledged: server.updatedAt } };
  return {
    sync: { acknowledged: server.updatedAt, base: server.text },
    ...(composer === server.text ? {} : { adopt: server.text }),
  };
}

/** Whether the composer has text to save: it differs from what the page last saved or adopted. */
export const dirty = (sync: DraftSync, composer: string) =>
  composer !== sync.base;

/** After a save of `text`: it is the page's base. */
export const saved = (sync: DraftSync, text: string): DraftSync => ({
  ...sync,
  base: text,
});
