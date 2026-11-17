import {
  defineDoc,
  ROOT_CONVERSATION_ID,
  type ConversationId,
  type DocumentReader,
  type Harness,
  type Observer,
  type Tx,
} from "@earendil-works/pi-durable";
import type { Context } from "@earendil-works/chord/context";
import { ConversationDoc, type ConversationMeta } from "./conversation-doc.ts";

/** The conversation's branches: Durable conversations of its store, and the one the next message goes to. */
export type BranchesState = {
  current: number;
  branches: {
    conversation: number;
    label: string | null;
    createdAt: number;
  }[];
};
const ONLY_ROOT = (): BranchesState => ({
  current: ROOT_CONVERSATION_ID,
  branches: [{ conversation: ROOT_CONVERSATION_ID, label: null, createdAt: 0 }],
});
/** The conversation's branches. An absent doc is conversation 1 alone: homes from before branches need no migration. */
export const BranchesDoc = defineDoc<BranchesState>({
  kind: "alex.branches",
  version: 1,
  scope: "session",
  initial: ONLY_ROOT,
  checkpointWhen: () => true,
});
export async function branchesOf(
  durable: Harness,
  context: Context,
): Promise<BranchesState> {
  return (await durable.snapshot(BranchesDoc, context)) ?? ONLY_ROOT();
}
/** The branch that runs: where the next message goes. Read it at each use; it changes. */
export async function currentConversation(
  durable: Harness,
  context: Context,
): Promise<ConversationId> {
  return ((await durable.snapshot(BranchesDoc, context))?.current ??
    ROOT_CONVERSATION_ID) as ConversationId;
}
/** The conversation-wide metadata (title, model, thinking, settled), kept on conversation 1, from any reader. */
export const conversationMeta = (reader: DocumentReader, context: Context) =>
  reader.snapshot(ConversationDoc, ROOT_CONVERSATION_ID, context);
/** The metadata as a draft, for writing in a commit. Never in a commit that forks: Durable refuses it. */
export const metaDraft = (tx: Tx) =>
  tx.doc(ConversationDoc, ROOT_CONVERSATION_ID);
/** Observes the metadata, for `Chat.meta`. */
export const observeMeta = (
  durable: Harness,
  observer: Observer<Readonly<ConversationMeta>>,
  context: Context,
) =>
  durable.observeDoc(ConversationDoc, ROOT_CONVERSATION_ID, observer, context);
/** Conversation 1 is never dropped and its label is the title. */
export const isOriginalBranch = (id: number) => id === ROOT_CONVERSATION_ID;
