// Adapted from pi/apps/p2/plugins/chat/session-start.ts (MIT).
/**
 * A new conversation's first message, before the conversation exists. Send on the new-conversation page chooses the
 * conversation's ID (a UUIDv7), opens `/c/<id>` at once, and shows the message there while `Conversations.create`
 * runs whenever the page is connected. A creation whose answer was lost with the connection is tried again with the
 * same ID and request ID, and answers the same conversation. A creation the server refuses puts the text back into
 * the new-conversation composer and returns there.
 *
 * Messages sent while the conversation is being created go to its outbox, which waits for its `Chat` reference.
 */
import type { ModelSelection, ThinkingLevel } from "@plugins/settings/contract";
import type { ReviewComment } from "@plugins/chat/contract";
import type { ReviewStart } from "@/features/reviews/review-store";
import { restorePreviewComments } from "@/features/files/preview-comments";
import { GIVE_UP, type Outgoing, retryDelay } from "./outbox";
import { NEW_DRAFT, restoreComposerText } from "./composer-text";

/** The conversation's ID, where and with which model it starts, and its first message. */
export type Start = {
  readonly id: string;
  readonly projectId: string | null;
  /** A new git worktree to work in, or `null` for the project folder. */
  readonly worktree: { readonly base: string; readonly branch: string } | null;
  /** A review of conversation `parent`, in its folder; the message is the prepared review prompt. */
  readonly review?: ReviewStart;
  /** A preview's comments the first message carries (never with `review`): a refused start puts them back. */
  readonly comments?: {
    readonly project: string;
    readonly comments: readonly ReviewComment[];
  };
  readonly model: ModelSelection;
  readonly thinking: ThinkingLevel;
  readonly message: Outgoing;
};

/** How the connected page creates the conversation, and what it does with the outcome. */
export type Creator = {
  /** Creates `start.id` (again, after a lost answer: the server answers the same row). */
  create(start: Start): Promise<{ submissionId: string }>;
  /** Whether `error` refuses the creation for good; anything else is retried. */
  refused(error: unknown): boolean;
  /** Puts the text of a refused creation back into the new-conversation composer, saying why. */
  restore(start: Start, error: unknown): void;
};

export class ConversationStarts {
  readonly #retryDelay: (attempt: number) => number;
  #starts: readonly Start[] = [];
  readonly #listeners = new Set<() => void>();
  #creator: Creator | undefined;
  #running = false;
  #attempt = 0;
  #retry: ReturnType<typeof setTimeout> | undefined;

  constructor(timing: { retryDelay?: (attempt: number) => number } = {}) {
    this.#retryDelay = timing.retryDelay ?? retryDelay;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };
  snapshot = (): readonly Start[] => this.#starts;
  /** The pending start of conversation `id`. */
  find = (id: string | undefined) =>
    this.#starts.find((start) => start.id === id);

  /** Queues a creation; it runs as soon as a creator is connected. */
  add(start: Start): void {
    this.#set([...this.#starts, start]);
    void this.#run();
  }

  /** How to create now, or undefined while it cannot work (offline, the catalog not live). */
  connect(creator: Creator | undefined): void {
    this.#creator = creator;
    if (creator) {
      this.#attempt = 0;
      void this.#run();
    }
  }

  #set(starts: readonly Start[]): void {
    this.#starts = starts;
    for (const listener of [...this.#listeners]) listener();
  }

  #drop(start: Start) {
    this.#set(this.#starts.filter((value) => value !== start));
  }

  /** Creates the conversations in order; a failure that is not a refusal waits and tries again. */
  async #run(): Promise<void> {
    if (this.#running) return;
    this.#running = true;
    clearTimeout(this.#retry);
    try {
      for (;;) {
        const creator = this.#creator;
        const start = this.#starts[0];
        if (!creator || !start) return;
        try {
          await creator.create(start);
          this.#attempt = 0;
          this.#drop(start);
        } catch (error) {
          if (creator.refused(error) || this.#attempt + 1 >= GIVE_UP) {
            this.#attempt = 0;
            this.#drop(start);
            creator.restore(start, error);
            continue;
          }
          this.#retry = setTimeout(
            () => void this.#run(),
            this.#retryDelay(this.#attempt++),
          );
          return;
        }
      }
    } finally {
      this.#running = false;
    }
  }
}

/** Puts a refused start's typed text (not its comments block) and its preview comments back on the new-chat page. */
export function restoreStartDraft(start: Start) {
  restoreComposerText(NEW_DRAFT, [start.message.typed ?? start.message.text]);
  if (start.comments)
    restorePreviewComments(start.comments.project, start.comments.comments);
}

/** The page's conversation starts. */
export const conversationStarts = new ConversationStarts();
