import { useSyncExternalStore } from "react";
import type { ReviewComment } from "@plugins/chat/contract";

/**
 * A project preview's comments, one list per project, kept for the page's life like the new-conversation text, and
 * writable from outside React: a refused start puts its comments back.
 */
const MAX = 200;
type List = { value: readonly ReviewComment[]; listeners: Set<() => void> };
const lists = new Map<string, List>();
const empty: readonly ReviewComment[] = [];
function list(project: string) {
  let value = lists.get(project);
  if (!value) {
    value = { value: empty, listeners: new Set() };
    lists.set(project, value);
  }
  return value;
}
export function previewComments(project: string) {
  return list(project).value;
}
export function setPreviewComments(
  project: string,
  comments: readonly ReviewComment[],
) {
  const entry = list(project);
  if (entry.value === comments) return;
  entry.value = comments.slice(0, MAX);
  for (const listener of [...entry.listeners]) listener();
}
/** Puts sent comments back in front of the ones added since, as a refused creation needs. */
export function restorePreviewComments(
  project: string,
  restored: readonly ReviewComment[],
) {
  if (!restored.length) return;
  const ids = new Set(restored.map((c) => c.id));
  setPreviewComments(project, [
    ...restored,
    ...previewComments(project).filter((c) => !ids.has(c.id)),
  ]);
}
/** Removes the comments a message sent, each only while it is unchanged: later additions and edits stay. */
export function removeSentPreviewComments(
  project: string,
  sent: readonly ReviewComment[],
) {
  const texts = new Map(sent.map((c) => [c.id, c.text]));
  setPreviewComments(
    project,
    previewComments(project).filter((c) => texts.get(c.id) !== c.text),
  );
}
export function usePreviewComments(project: string) {
  const entry = list(project);
  return useSyncExternalStore(
    (listener) => {
      entry.listeners.add(listener);
      return () => {
        entry.listeners.delete(listener);
      };
    },
    () => entry.value,
  );
}
