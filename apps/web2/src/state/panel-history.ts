import {
  arr,
  bool,
  compile,
  int,
  lit,
  obj as closed,
  oneOf,
  opt,
  str,
  union,
} from "@earendil-works/pi-schema";
import { createEffect, createSignal, onCleanup } from "solid-js";
import type { PanelState, RightPanel } from "./right-panel";

/** Where the right column's state lives in `history.state`, beside the router's own keys. */
export const HISTORY_KEY = "alex.web2.panel";

// Fields a later version adds are kept, not refused: an older page reading a newer entry shows what it knows.
const obj: typeof closed = (properties, options) =>
  closed(properties, { ...options, open: true });
const text = str({ minLength: 1, maxLength: 4096 });
const view = union([
  obj({ kind: lit("file"), path: text }),
  obj({
    kind: lit("diff"),
    path: text,
    stage: opt(oneOf(["staged", "unstaged"])),
    commit: opt(text),
  }),
  obj({ kind: lit("commit"), hash: text, short: text }),
]);
const stack = obj({ folder: text, views: arr(view, { maxItems: 8 }) });
const folderKind = oneOf(["files", "changes"]);
const record = compile(
  obj({
    v: lit(1),
    open: bool(),
    aside: union([
      obj({ kind: folderKind }),
      obj({ kind: lit("activity"), call: opt(text) }),
      obj({ kind: lit("reviews") }),
      obj({
        kind: lit("artifacts"),
        id: opt(text),
        version: opt(int({ minimum: 1 })),
        full: opt(lit(true)),
      }),
    ]),
    folder: folderKind,
    stacks: obj({ files: opt(stack), changes: opt(stack) }),
  }),
);

/** The right column's state in a history entry, which any build may have written: `undefined` unless it reads. */
export function readEntry(state: unknown): PanelState | undefined {
  const value =
    state && typeof state === "object"
      ? (state as Record<string, unknown>)[HISTORY_KEY]
      : undefined;
  if (!record.check(value)) return undefined;
  const { v: _v, ...shown } = value as unknown as PanelState & { v: 1 };
  return shown;
}

/**
 * Restores an entry's view on reload or traversal, except Activity closes when the conversation changes.
 * A new conversation entry can't carry over file stacks or a selected artifact from another conversation.
 */
export function onEntry(
  shown: PanelState,
  saved: PanelState | undefined,
  conversationChanged: boolean,
): PanelState | undefined {
  if (!conversationChanged) return saved;
  const next = saved ?? { ...shown, stacks: {} };
  if (next.aside.kind === "activity")
    return { ...next, open: false, aside: { kind: next.folder } };
  if (!saved && next.aside.kind === "artifacts")
    return { ...next, aside: { kind: "artifacts" } };
  return next;
}

const conversationOf = (path: string) => /^\/c\/([^/?#]+)/.exec(path)?.[1];

/**
 * Keeps the right column's state in the current history entry, never adding one: Back still goes to the previous page.
 * When the page moves to another entry, it shows what that entry kept, so a reload or Back opens what was open there.
 *
 * `location` is the router's committed URL, hash included. A URL alone doesn't tell entries apart (Back between two
 * entries of one URL), so every `popstate` counts as a move too.
 */
export function followHistory(panel: RightPanel, location: () => string) {
  const [traversals, setTraversals] = createSignal(0, { ownedWrite: true });
  const traversed = () => setTraversals((n) => n + 1);
  window.addEventListener("popstate", traversed);
  onCleanup(() => window.removeEventListener("popstate", traversed));
  let entry: string | undefined;
  let at: string | undefined;
  createEffect(
    () => ({
      entry: `${traversals()} ${location()}`,
      path: location(),
      state: panel.state(),
    }),
    ({ entry: moved, path: now, state: shown }) => {
      let state = shown;
      if (moved !== entry) {
        entry = moved;
        const changed =
          at !== undefined && conversationOf(now) !== conversationOf(at);
        at = now;
        const next = onEntry(state, readEntry(history.state), changed);
        if (next) {
          panel.restore(next, changed);
          state = next;
        }
      }
      history.replaceState(
        {
          ...(history.state as object | null),
          [HISTORY_KEY]: { v: 1, ...state },
        },
        "",
      );
    },
  );
}
