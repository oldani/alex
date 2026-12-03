import { expectGranted, type Reference, type With } from "@alex/app/v1";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import {
  Conversations,
  CONVERSATIONS_OWNER,
} from "@plugins/conversations/contract";
import { Chat, type ConfigureChange } from "@plugins/chat/contract";
import type { ModelSelection, ThinkingLevel } from "@plugins/settings/contract";
import { withContract } from "@/lib/chord";
import { uuidv7 } from "@/lib/ids";
export type SendMode = "steer" | "followUp";
type Catalog = With<
  Reference<typeof Conversations>,
  (typeof CONVERSATIONS_OWNER)[number]
>;
const catalog = <T>(fn: (ref: Catalog) => Promise<T>) =>
  withContract(Conversations, {}, (ref) =>
    fn(expectGranted(ref, ...CONVERSATIONS_OWNER)),
  );
const chat = <T>(id: string, fn: (ref: Reference<typeof Chat>) => Promise<T>) =>
  withContract(Chat, { conversation: id }, fn);
export const createConversation = (input: {
  id: string;
  projectId: string | null;
  model: ModelSelection;
  thinking: ThinkingLevel;
  content: string;
  requestId: string;
  worktree?: { base: string; branch: string };
}) => catalog((ref) => ref.create(input, ctx));
export const getConversation = (id: string) =>
  catalog((ref) => ref.get({ id }, ctx));
export const continueRun = (id: string) =>
  chat(id, (ref) => ref.continue({ requestId: uuidv7() }, ctx));
export const stop = (id: string) => chat(id, (ref) => ref.stop({}, ctx));
export const withdraw = (id: string, submissionId: string) =>
  chat(id, (ref) => ref.withdraw({ submissionId }, ctx));
export const updateConversation = (id: string, change: ConfigureChange) =>
  chat(id, (ref) => ref.configure(change, ctx));
export const markRead = (id: string, through: number) =>
  catalog((ref) => ref.markRead({ id, through }, ctx));
export const deleteSettledConversations = () =>
  catalog((ref) => ref.deleteSettled({}, ctx));
export const retryWorker = (id: string) =>
  catalog((ref) => ref.retryWorker({ id }, ctx));
/** Continues at `entry` with pi's rules: the branch it switched to, and the picked user message's text. */
export const navigate = (id: string, entry: number) =>
  chat(id, (ref) => ref.navigate({ entry: String(entry) }, ctx));
export const selectBranch = (id: string, branch: string) =>
  chat(id, (ref) => ref.select({ branch }, ctx));
export const branchTree = (id: string) => chat(id, (ref) => ref.tree({}, ctx));
