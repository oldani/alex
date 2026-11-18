import { useSyncExternalStore } from "react";

/**
 * The composer's text per conversation (`NEW_DRAFT` before one exists), kept for the page's life like Chord's page state,
 * and writable from outside React: the outbox puts a refused message back while its sender runs.
 */
/** The new-conversation page's key. */
export const NEW_DRAFT = "alex.new-draft";
type Text = { value: string; listeners: Set<() => void> };
const texts = new Map<string, Text>();
const anyListeners = new Set<() => void>();
/** Every key that has had a composer text: conversation IDs and `NEW_DRAFT`. */
export const composerKeys = () => [...texts.keys()];
/** Calls `listener` when any composer text changes. */
export function subscribeComposerTexts(listener: () => void): () => void {
  anyListeners.add(listener);
  return () => {
    anyListeners.delete(listener);
  };
}
function text(key: string) {
  let value = texts.get(key);
  if (!value) {
    value = { value: "", listeners: new Set() };
    texts.set(key, value);
  }
  return value;
}
export function readComposerText(key: string) {
  return text(key).value;
}
export function setComposerText(key: string, value: string) {
  const entry = text(key);
  if (entry.value === value) return;
  entry.value = value;
  for (const listener of [...entry.listeners, ...anyListeners]) listener();
}
/** Puts `restored` texts back in front of what is typed now, each its own paragraph. */
export function restoreComposerText(key: string, restored: readonly string[]) {
  const parts = [...restored, readComposerText(key)].filter((part) =>
    part.trim(),
  );
  if (restored.length) setComposerText(key, parts.join("\n\n"));
}
export function useComposerText(key: string) {
  const entry = text(key);
  const value = useSyncExternalStore(
    (listener) => {
      entry.listeners.add(listener);
      return () => {
        entry.listeners.delete(listener);
      };
    },
    () => entry.value,
  );
  return [value, (next: string) => setComposerText(key, next)] as const;
}
/** Moves focus to the message input, as after a branch pick. */
export function focusComposer() {
  document
    .querySelector<HTMLTextAreaElement>("[data-composer] textarea")
    ?.focus();
}
