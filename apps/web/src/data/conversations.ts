import type { ConversationId } from "@alex/app/v1";
import {
  ConversationListView,
  ConversationRow,
  Conversations,
  CONVERSATIONS_OWNER,
} from "@plugins/conversations/contract";
import { ConversationStatus, STATUS_OWNER } from "@plugins/status/contract";
import { uuidv7 } from "@/lib/ids";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, grantedOf, ready, type Chord } from "./chord";

export type ConversationsData = ReturnType<typeof chordConversations>;

export function chordConversations(chord: Chord) {
  const view = uuidv7();
  const list = contract(
    chord,
    ConversationListView,
    () => ({ view, scope: "[]" }),
    { follow: ["list"] },
  );
  const status = contract(chord, ConversationStatus, () => ({}));
  const catalog = contract(chord, Conversations, () => ({}));
  const owner = grantedOf(catalog, ...CONVERSATIONS_OWNER);
  const statusOwner = grantedOf(status, ...STATUS_OWNER);
  const call = () => ready(owner);
  return {
    rename: async (id: ConversationId, title: string) =>
      (await call()).rename({ id, title }, context()),
    settle: async (id: ConversationId, settled: boolean) =>
      (await call()).settle({ id, settled }, context()),
    /** Marks `id` read through entry `through`; the catalog never moves it back. */
    markRead: async (id: ConversationId, through: number) =>
      (await call()).markRead({ id, through }, context()),
    retryWorker: async (id: ConversationId) =>
      (await call()).retryWorker({ id }, context()),
    deleteSettled: async () => (await call()).deleteSettled({}, context()),
    /** The loaded pages of the sidebar, newest activity first, 50 at a time. */
    list: createLive(() => list.ref()?.list),
    loadOlder: async () => (await ready(list.ref)).loadOlder(context()),
    statuses: createLive(() => statusOwner()?.statuses),
    /** One row, whether or not the sidebar loaded it; `null` once it's gone. Call it in a component. */
    useRow(id: () => ConversationId | undefined) {
      const held = contract(chord, ConversationRow, () => {
        const value = id();
        return value ? { id: value } : undefined;
      });
      return createLive(() => held.ref()?.row);
    },
  };
}
