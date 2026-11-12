// Adapted from pi/apps/p2/plugins/search/worker.ts and src/runtime/commits.ts (MIT).
// Feeds the conversation's user and assistant text into the server index with acknowledged catch-up.
import { setTimeout as sleep } from "node:timers/promises";
import {
  AssistantEntry,
  ROOT_CONVERSATION_ID,
  type CommitObservation,
  type CommitPublication,
  type Conversation,
  type Cursor,
  type EntryId,
  type EntryRecord,
  type Harness,
} from "@earendil-works/pi-durable";
import {
  defineFacet,
  forbidden,
  inVariant,
  local,
  method,
  obj,
  signalOf,
  type Ctx,
} from "@alex/app/v1";
import { harnessOf } from "@alex/app/v1/worker";
import { type IndexedMessage, IndexScan, SearchFeed } from "./contract.ts";

const PAGE = 200;
/** The entry kind a sent message is placed as (the chat plugin's). */
const USER_ENTRY = "alex.user";

const Indexer = local("alex.search-indexer", {
  version: 1,
  params: {},
  members: { scan: method(obj({})) },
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
 * Sends the entries after the server's cursor up to the newest committed when it started, a page at a time; each call
 * returns once the server committed it. Each page moves the cursor to its last entry: entries are committed in ID
 * order, so every entry up to there was in this page or an earlier one, and an interruption resumes after the last
 * committed page (indexing is idempotent by entry ID anyway). A refused batch (the index was cleared) starts over from
 * the new cursor.
 */
async function catchUp(root: Conversation, feed: Feed, ctx: Ctx) {
  for (;;) {
    const { through, epoch } = await feed.cursor({}, ctx);
    const upper = (await root.entries({}, 1, undefined, ctx)).items[0]?.id;
    if (upper === undefined || upper <= through) return;
    let cursor: Cursor | undefined;
    let accepted = true;
    do {
      const page = await root.entries(
        {
          minEntryId: (through + 1) as EntryId,
          maxEntryId: upper,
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
      ({ accepted } = await feed.index(
        {
          epoch,
          messages,
          through:
            cursor === undefined ? upper : (page.items.at(-1)?.id ?? through),
        },
        ctx,
      ));
    } while (accepted && cursor !== undefined);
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
    const root = self.open(
      async (ctx) => {
        const value = await harness().durable.conversation(
          ROOT_CONVERSATION_ID,
          ctx,
        );
        if (!value) throw new Error("Conversation missing");
        return value;
      },
      () => {},
    );
    /** One scan at a time: the loop's and the server's (a rebuild) share it. */
    let running: Promise<void> = Promise.resolve();
    const scan = (ctx: Ctx) => {
      const next = running.then(() => catchUp(root.value, feed(), ctx));
      running = next.catch(() => {});
      return next;
    };
    // A watch is not an audit log: scan history at start and after every entry commit, so crashes lose nothing.
    self.onLive(async (ctx) => {
      const signal = signalOf(ctx);
      while (!signal.aborted) {
        const seen = commits.value.version;
        try {
          await scan(ctx);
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
    return {
      scan: async (_args, ctx) => {
        await scan(ctx);
        return null;
      },
    };
  });

  host.serve(IndexScan, (_, principal, self) => {
    if (principal.kind !== "server") throw forbidden("Server only");
    const indexer = self.get(Indexer, {});
    return {
      variant: "server",
      members: { scan: (args, ctx) => indexer.scan(args, ctx) },
    };
  });
});
