import type { CatalogRow } from "@plugins/conversations/contract";
import {
  ConversationListView,
  ConversationRow,
  Conversations,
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
  rename(id: string, title: string): Promise<unknown>;
  settle(id: string, settled: boolean): Promise<unknown>;
  /** Marks `id` read through entry `through`; the catalog never moves it back. */
  markRead(id: string, through: number): Promise<unknown>;
  retryWorker(id: string): Promise<unknown>;
  deleteSettled(): Promise<{ deleted: number }>;
};

export function chordConversations(chord: Chord): ConversationsData {
  const view = uuidv7();
  const list = contract(chord, ConversationListView, () => ({
    view,
    scope: "[]",
  }));
  const status = contract(chord, ConversationStatus, () => ({}));
  const catalog = contract(chord, Conversations, () => ({}));
  const call = async () => owner(await ready(catalog.ref));
  return {
    rename: async (id, title) =>
      (await call()).rename({ id, title }, context()),
    settle: async (id, settled) =>
      (await call()).settle({ id, settled }, context()),
    markRead: async (id, through) =>
      (await call()).markRead({ id, through }, context()),
    retryWorker: async (id) => (await call()).retryWorker({ id }, context()),
    deleteSettled: async () => (await call()).deleteSettled({}, context()),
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
