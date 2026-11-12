import type { Outgoing } from "./outbox";

/** What the server shows of this page's messages: placed entries by request ID, queued inputs by submission ID. */
export type Shown = {
  readonly placed: ReadonlySet<string>;
  readonly queued: ReadonlySet<string>;
};

/** Whether the server shows `message` itself: its entry is in the transcript, or its accepted input is queued. */
export const shownByServer = (message: Outgoing, shown: Shown) =>
  shown.placed.has(message.id) ||
  (message.sent !== undefined && shown.queued.has(message.sent.submissionId));

/**
 * The outgoing messages the page still shows, by identity only: an unaccepted message always shows ("sending");
 * an accepted one until the server shows it ("queued" for a follow-up behind a run, otherwise "sent").
 */
export function pendingMessages(
  outgoing: readonly Outgoing[],
  shown: Shown,
  busy: boolean,
) {
  return outgoing
    .filter((message) => !shownByServer(message, shown))
    .map((message) => ({
      ...message,
      status: !message.sent
        ? ("sending" as const)
        : busy && message.whenBusy === "followUp"
          ? ("queued" as const)
          : ("sent" as const),
    }));
}

/** The request IDs of placed messages in `entries` (`alex.user` entries carry `{ requestId }`). */
export function placedRequests(
  entries: readonly { kind: string; data?: unknown }[],
): Set<string> {
  const ids = new Set<string>();
  for (const entry of entries) {
    const data = entry.data;
    if (
      entry.kind === "alex.user" &&
      typeof data === "object" &&
      data !== null &&
      "requestId" in data &&
      typeof data.requestId === "string"
    )
      ids.add(data.requestId);
  }
  return ids;
}
