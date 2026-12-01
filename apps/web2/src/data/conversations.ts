import {
  ConversationListView,
  ConversationRow,
  Conversations,
} from "@plugins/conversations/contract";
import { ConversationStatus } from "@plugins/status/contract";
import { uuidv7 } from "@/lib/ids";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, owner, ready, type Chord } from "./chord";

export type ConversationsData = ReturnType<typeof chordConversations>;

export function chordConversations(chord: Chord) {
  const view = uuidv7();
  const list = contract(chord, ConversationListView, () => ({
    view,
    scope: "[]",
  }));
  const status = contract(chord, ConversationStatus, () => ({}));
  const catalog = contract(chord, Conversations, () => ({}));
  const call = async () => owner(await ready(catalog.ref));
  return {
    rename: async (id: string, title: string) =>
      (await call()).rename({ id, title }, context()),
    settle: async (id: string, settled: boolean) =>
      (await call()).settle({ id, settled }, context()),
    /** Marks `id` read through entry `through`; the catalog never moves it back. */
    markRead: async (id: string, through: number) =>
      (await call()).markRead({ id, through }, context()),
    retryWorker: async (id: string) =>
      (await call()).retryWorker({ id }, context()),
    deleteSettled: async () => (await call()).deleteSettled({}, context()),
    /** The loaded pages of the sidebar, newest activity first, 50 at a time. */
    list: createLive(() => list.ref()?.list),
    loadOlder: async () => (await ready(list.ref)).loadOlder(context()),
    statuses: createLive(() => {
      const ref = status.ref();
      return ref && owner(ref).statuses;
    }),
    /** One row, whether or not the sidebar loaded it; `null` once it's gone. Call it in a component. */
    useRow(id: () => string | undefined) {
      const held = contract(chord, ConversationRow, () => {
        const value = id();
        return value ? { id: value } : undefined;
      });
      return createLive(() => held.ref()?.row);
    },
  };
}
