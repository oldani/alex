import type { CatalogRow } from "@plugins/conversations/contract";
import {
  ConversationListView,
  ConversationRow,
} from "@plugins/conversations/contract";
import type { ConversationWorkerStatus } from "@plugins/status/contract";
import { ConversationStatus } from "@plugins/status/contract";
import { uuidv7 } from "@/lib/ids";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, owner, ready, type Chord } from "./chord";

export type ConversationList = {
  rows: readonly CatalogRow[];
  moreAfter: boolean;
};

export type ConversationsData = {
  /** The loaded pages of the sidebar, newest activity first, 50 at a time. */
  list: () => ConversationList | undefined;
  loadOlder(): Promise<unknown>;
  statuses: () =>
    | Readonly<Record<string, ConversationWorkerStatus>>
    | undefined;
  /** One row, whether or not the sidebar loaded it; `null` once it's gone. Call it in a component. */
  useRow(id: () => string | undefined): () => CatalogRow | null | undefined;
};

export function chordConversations(chord: Chord): ConversationsData {
  const view = uuidv7();
  const list = contract(chord, ConversationListView, () => ({
    view,
    scope: "[]",
  }));
  const status = contract(chord, ConversationStatus, () => ({}));
  return {
    list: createLive(() => list.ref()?.list),
    loadOlder: async () => (await ready(list.ref)).loadOlder(context()),
    statuses: createLive(() => {
      const ref = status.ref();
      return ref && owner(ref).statuses;
    }),
    useRow(id) {
      const held = contract(chord, ConversationRow, () => {
        const value = id();
        return value ? { id: value } : undefined;
      });
      return createLive(() => held.ref()?.row);
    },
  };
}
