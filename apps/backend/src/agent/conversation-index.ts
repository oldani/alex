import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import {
  LiveDoc,
  type ConversationId,
  type Cursor,
  type EntryRecord,
  type Harness,
  type Tx,
} from "@earendil-works/pi-durable";
import type { ConversationStatus, ConversationSummary } from "@alex/protocol";
import {
  AlexConversationDoc,
  type AlexConversation,
} from "./conversation-doc.js";

const NOTIFY_DELAY_MS = 250;
/** Entries read per conversation at boot to find its last activity; display-only entries carry no timestamp. */
const ACTIVITY_SCAN = 20;

export type ConversationIndex = Awaited<
  ReturnType<typeof buildConversationIndex>
>;

type Row = { meta: Readonly<AlexConversation>; updatedAt: number };

function status(working: boolean, settled: boolean): ConversationStatus {
  if (working) return "working";
  return settled ? "settled" : "waiting";
}

function lastActivity(entries: readonly EntryRecord[]): number | undefined {
  for (const entry of entries) {
    const times = entry.model?.map((message) => message.timestamp) ?? [];
    if (times.length > 0) return Math.max(...times);
  }
  return undefined;
}

async function lastActivityAt(tx: Tx, id: ConversationId) {
  const page = await tx.scanEntries(
    { conversationId: id, order: "descending" },
    ACTIVITY_SCAN,
  );
  return lastActivity(page.items);
}

export async function buildConversationIndex(harness: Harness) {
  // Holds every conversation with Alex metadata, deleted ones too, so a later change can restore its row.
  const rows = new Map<ConversationId, Row>();
  // Kept apart from rows: a pi.live change may precede its conversation's Alex doc in one publication.
  const working = new Set<ConversationId>();
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  let cursor: Cursor | undefined;
  do {
    const page = await harness.commit(async (tx) => {
      const conversations = await tx.scanConversations({}, 200, cursor);
      const activity = new Map<ConversationId, number | undefined>();
      for (const { id } of conversations.items)
        activity.set(id, await lastActivityAt(tx, id));
      return { ...conversations, activity };
    }, BACKGROUND_CONTEXT);
    await Promise.all(
      page.items.map(async ({ id }) => {
        const [meta, live] = await Promise.all([
          harness.snapshot(AlexConversationDoc, id, BACKGROUND_CONTEXT),
          harness.snapshot(LiveDoc, id, BACKGROUND_CONTEXT),
        ]);
        // Task-owned children have no Alex metadata and stay out of the list.
        if (!meta) return;
        rows.set(id, {
          meta,
          updatedAt: page.activity.get(id) ?? meta.createdAt,
        });
        if (live?.run !== undefined) working.add(id);
      }),
    );
    cursor = page.next;
  } while (cursor);

  const observation = harness.observeCommits({
    advance(publication) {
      let changed = false;
      // Change order is unspecified: documents first, then entry timestamps.
      for (const change of publication.changes) {
        if (change.type !== "document" || change.kind !== "change") continue;
        const id = change.conversationId;
        if (id === undefined) continue;
        if (change.record.kind === "alex.conversation") {
          // This revision was validated by the document definition, inside our agent boundary.
          const meta = change.value as AlexConversation;
          rows.set(id, {
            meta,
            updatedAt: rows.get(id)?.updatedAt ?? meta.createdAt,
          });
          changed = true;
        } else if (change.record.kind === "pi.live") {
          const run = change.value.run !== undefined;
          if (run === working.has(id)) continue;
          if (run) working.add(id);
          else working.delete(id);
          changed = true;
        }
      }
      for (const change of publication.changes) {
        if (change.type !== "entry") continue;
        const row = rows.get(change.value.conversationId);
        if (!row) continue;
        row.updatedAt = lastActivity([change.value]) ?? Date.now();
        changed = true;
      }
      if (!changed) return;
      timer ??= setTimeout(() => {
        timer = undefined;
        for (const listener of listeners) listener();
      }, NOTIFY_DELAY_MS);
    },
    end() {},
  });

  function summary(id: ConversationId, row: Row): ConversationSummary {
    return {
      id: String(id),
      title: row.meta.title,
      projectId: row.meta.projectId,
      status: status(working.has(id), row.meta.settled),
      createdAt: row.meta.createdAt,
      updatedAt: row.updatedAt,
    };
  }
  return {
    list(): ConversationSummary[] {
      const summaries: ConversationSummary[] = [];
      for (const [id, row] of rows)
        if (row.meta.deletedAt === null) summaries.push(summary(id, row));
      return summaries.sort((a, b) => b.updatedAt - a.updatedAt);
    },
    /** A live conversation's summary. */
    get(id: ConversationId): ConversationSummary | undefined {
      const row = rows.get(id);
      return row && row.meta.deletedAt === null ? summary(id, row) : undefined;
    },
    /** The conversation a creation request made, including after a restart. */
    byRequestId(requestId: string): ConversationId | undefined {
      for (const [id, row] of rows)
        if (row.meta.requestId === requestId) return id;
      return undefined;
    },
    /** Live conversations that run in a scratch folder. */
    scratchIds(): ConversationId[] {
      return [...rows]
        .filter(([, row]) => row.meta.scratch && row.meta.deletedAt === null)
        .map(([id]) => id);
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    close() {
      observation.detach();
      if (timer) clearTimeout(timer);
      timer = undefined;
      listeners.clear();
    },
  };
}
