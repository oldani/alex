import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import {
  LiveDoc,
  type Harness,
  type ConversationId,
  type Cursor,
} from "@earendil-works/pi-durable";
import type { ConversationSummary } from "@alex/protocol";
import {
  AlexConversationDoc,
  type AlexConversation,
} from "./conversation-doc.js";

export async function buildConversationIndex(harness: Harness) {
  const rows = new Map<ConversationId, ConversationSummary>();
  const metadata = new Map<ConversationId, Readonly<AlexConversation>>();
  const working = new Set<ConversationId>();
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  function upsert(id: ConversationId) {
    const meta = metadata.get(id);
    if (!meta || meta.deletedAt !== null) {
      rows.delete(id);
      return;
    }
    rows.set(id, {
      id: String(id),
      title: meta.title,
      projectId: meta.projectId,
      status: working.has(id)
        ? "working"
        : meta.settled
          ? "settled"
          : "waiting",
      createdAt: meta.createdAt,
      updatedAt: rows.get(id)?.updatedAt ?? meta.createdAt,
    });
  }
  let cursor: Cursor | undefined;
  do {
    const page = await harness.commit(
      (tx) => tx.scanConversations({}, 200, cursor),
      BACKGROUND_CONTEXT,
    );
    for (const conversation of page.items) {
      const meta = await harness.snapshot(
        AlexConversationDoc,
        conversation.id,
        BACKGROUND_CONTEXT,
      );
      if (!meta) continue;
      metadata.set(conversation.id, meta);
      const live = await harness.snapshot(
        LiveDoc,
        conversation.id,
        BACKGROUND_CONTEXT,
      );
      if (live?.run !== undefined) working.add(conversation.id);
      upsert(conversation.id);
    }
    cursor = page.next;
  } while (cursor);
  const observation = harness.observeCommits({
    advance(publication) {
      // Change order is unspecified: documents first, then entry timestamps.
      for (const change of publication.changes) {
        if (
          change.type !== "document" ||
          change.kind !== "change" ||
          change.conversationId === undefined
        )
          continue;
        const id = change.conversationId;
        if (change.record.kind === "alex.conversation") {
          // This revision was validated by the document definition, inside our agent boundary.
          metadata.set(id, change.value as AlexConversation);
        } else if (change.record.kind === "pi.live") {
          if (change.value.run !== undefined) working.add(id);
          else working.delete(id);
        } else continue;
        upsert(id);
      }
      for (const change of publication.changes) {
        if (change.type !== "entry") continue;
        const row = rows.get(change.value.conversationId);
        if (row)
          rows.set(change.value.conversationId, {
            ...row,
            updatedAt: Date.now(),
          });
      }
      if (!timer)
        timer = setTimeout(() => {
          timer = undefined;
          for (const listener of listeners) listener();
        }, 250);
    },
    end() {},
  });
  return {
    list: () => [...rows.values()].sort((a, b) => b.updatedAt - a.updatedAt),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    close() {
      observation.detach();
      if (timer) clearTimeout(timer);
      listeners.clear();
    },
  };
}
