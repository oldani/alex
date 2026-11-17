// Adapted from pi/apps/p2/plugins/search/worker.ts and src/runtime/commits.ts (MIT).
// Feeds the conversation's user and assistant text into the server index with acknowledged catch-up.
import { setTimeout as sleep } from "node:timers/promises";
import {
  AssistantEntry,
  type CommitObservation,
  type CommitPublication,
  type ConversationId,
  type ConversationRecord,
  type Cursor,
  type EntryId,
  type EntryRecord,
  type Harness,
} from "@earendil-works/pi-durable";
import {
  defineFacet,
  inVariant,
  local,
  signalOf,
  type Ctx,
} from "@alex/app/v1";
import { branchesOf, harnessOf } from "@alex/app/v1/worker";
import { type IndexedMessage, SearchFeed } from "./contract.ts";

const PAGE = 200;
/** The entry kind a sent message is placed as (the chat plugin's). */
const USER_ENTRY = "alex.user";

const Indexer = local("alex.search-indexer", {
  version: 1,
  params: {},
  members: {},
});

/** Wakes the catch-up loop after entry commits. Subscribed before the first scan, so no commit is missed. */
class CommitSignal {
  version = 0;
  readonly #waiters = new Set<() => void>();
  readonly #observation: CommitObservation;
  constructor(harness: Harness) {
    this.#observation = harness.observeCommits({
      advance: (publication: CommitPublication) => {
        if (!publication.changes.some((change) => change.type === "entry"))
          return;
        this.version++;
        for (const wake of [...this.#waiters]) wake();
      },
      end: () => {},
    });
  }
  next(seen: number, signal: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
      if (signal.aborted) return reject(signal.reason);
      if (this.version !== seen) return resolve();
      const done = () => {
        this.#waiters.delete(wake);
        signal.removeEventListener("abort", abort);
      };
      const wake = () => {
        done();
        resolve();
      };
      const abort = () => {
        done();
        reject(signal.reason);
      };
      this.#waiters.add(wake);
      signal.addEventListener("abort", abort, { once: true });
    });
  }
  close() {
    this.#observation.detach();
  }
}

/**
 * What a message said: the typed text of a person's input (Alex's or Durable's user entries, compaction summaries
 * excluded), the text parts of an answer. Tool results and thinking are not indexed.
 */
export function indexedMessage(entry: EntryRecord): IndexedMessage | undefined {
  const message = entry.model?.[0];
  if (!message) return undefined;
  let text: string;
  if (message.role === "user") {
    if (entry.kind !== USER_ENTRY && entry.kind !== "pi.user") return undefined;
    text =
      typeof message.content === "string"
        ? message.content
        : message.content
            .flatMap((part) => (part.type === "text" ? [part.text] : []))
            .join("\n");
  } else if (message.role === "assistant" && AssistantEntry.is(entry)) {
    text = message.content
      .flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("\n");
  } else return undefined;
  if (!text.trim()) return undefined;
  return {
    entryId: entry.id,
    branch: entry.conversationId,
    role: message.role,
    timestamp: message.timestamp,
    text,
  };
}

type Feed = {
  cursor(args: object, ctx: Ctx): Promise<{ through: number; epoch: string }>;
  index(
    batch: { epoch: string; messages: IndexedMessage[]; through: number },
    ctx: Ctx,
  ): Promise<{ accepted: boolean }>;
};

/**
 * Sends the entries after the server's cursor up to the newest committed when it started, branch by branch, a page at
 * a time; each call returns once the server committed it. Each branch sends only its own entries (after its fork
 * point): inherited ones belong to the branch that stores them.
 *
 * Entry IDs are store-wide and interleave across branches, so a page of one branch says nothing about the others'
 * entries below its last ID: every batch but the last keeps the cursor where the pass started, and only the pass's
 * last batch moves it to the pass's upper bound, with that batch's messages. Indexing is idempotent by entry ID, so an interrupted pass only repeats work. A
 * refused batch (the index was cleared) starts over from the new cursor.
 */
async function catchUp(durable: Harness, feed: Feed, ctx: Ctx) {
  for (;;) {
    const { through, epoch } = await feed.cursor({}, ctx);
    const { branches } = await branchesOf(durable, ctx);
    const listed = await durable.commit(async (tx) => {
      const found: { record: ConversationRecord; latest: number }[] = [];
      for (const { conversation } of branches) {
        const id = conversation as ConversationId;
        const record = await tx.conversation(id);
        const latest = await tx.latestEntryId(id);
        if (record && latest !== undefined) found.push({ record, latest });
      }
      return found;
    }, ctx);
    // A branch with nothing after the cursor has nothing to send.
    const changed = listed.filter(({ latest }) => latest > through);
    const upper = Math.max(0, ...changed.map(({ latest }) => latest));
    if (upper <= through) return;
    let accepted = true;
    let finished = false;
    for (const [index, { record }] of changed.entries()) {
      const conversation = await durable.conversation(record.id, ctx);
      if (!conversation) continue;
      let cursor: Cursor | undefined;
      do {
        const page = await conversation.entries(
          {
            minEntryId: (Math.max(through, record.parent?.at ?? 0) +
              1) as EntryId,
            maxEntryId: upper as EntryId,
            order: "ascending",
          },
          PAGE,
          cursor,
          ctx,
        );
        cursor = page.next;
        const messages = page.items.flatMap((entry) => {
          const message = indexedMessage(entry);
          return message ? [message] : [];
        });
        // The pass's last page moves the cursor with its messages, in one batch.
        finished = index === changed.length - 1 && cursor === undefined;
        if (messages.length || finished)
          ({ accepted } = await feed.index(
            { epoch, messages, through: finished ? upper : through },
            ctx,
          ));
      } while (accepted && cursor !== undefined);
      if (!accepted) break;
    }
    if (accepted && !finished)
      ({ accepted } = await feed.index(
        { epoch, messages: [], through: upper },
        ctx,
      ));
    if (accepted) return;
  }
}

export default defineFacet((host) => {
  host.serve(Indexer, (_, self) => {
    const harness = harnessOf(self);
    const feedRef = self.get(SearchFeed, {});
    const feed = (): Feed => {
      const value = inVariant(feedRef, "worker");
      if (!value) throw new Error("Search feed unavailable");
      return value;
    };
    const commits = self.open(
      async () => new CommitSignal(harness().durable),
      (signal) => signal.close(),
    );
    // A watch is not an audit log: scan history at start and after every entry commit, so crashes lose nothing.
    self.onLive(async (ctx) => {
      const signal = signalOf(ctx);
      while (!signal.aborted) {
        const seen = commits.value.version;
        try {
          await catchUp(harness().durable, feed(), ctx);
        } catch (error) {
          if (signal.aborted) return;
          // The server was unreachable or reloading: ask for its cursor again and retry the range.
          console.error("search: indexing failed, retrying", error);
          await sleep(1000, undefined, { signal }).catch(() => {});
          continue;
        }
        await commits.value.next(seen, signal).catch(() => {});
      }
    });
    return {};
  });
});
