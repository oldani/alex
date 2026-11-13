import { describe, expect, it } from "vitest";
import type { Outgoing } from "./outbox";
import { pendingMessages, placedRequests, type Shown } from "./reconcile";

const message = (
  id: string,
  sent?: string,
  whenBusy: Outgoing["whenBusy"] = "steer",
): Outgoing => ({
  id,
  text: `text ${id}`,
  draft: { text: `text ${id}`, comments: [] },
  whenBusy,
  item: { kind: "user", key: `outgoing:${id}`, content: `text ${id}` },
  ...(sent ? { sent: { submissionId: sent } } : {}),
});
const entry = (id: number, kind: string, data?: unknown) => ({
  id,
  kind,
  ...(data === undefined ? {} : { data }),
});
const shown = (
  entries: ReturnType<typeof entry>[],
  queued: string[] = [],
): Shown => ({
  placed: placedRequests(entries),
  queued: new Set(queued),
});
const ids = (values: { id: string; status: string }[]) =>
  values.map((value) => `${value.id}:${value.status}`);

describe("outgoing reconciliation", () => {
  it("keeps an unaccepted message while unrelated answers stream in", () => {
    const outgoing = [message("a")];
    // The send has not answered; an assistant answer and another device's message arrive.
    const entries = [
      entry(10, "pi.assistant"),
      entry(11, "alex.user", { requestId: "other-device" }),
      entry(12, "pi.assistant"),
    ];
    expect(ids(pendingMessages(outgoing, shown(entries), true))).toEqual([
      "a:sending",
    ]);
  });

  it("keeps an accepted message until its own entry or queued input shows", () => {
    const outgoing = [message("a", "7"), message("b", "8", "followUp")];
    expect(
      ids(pendingMessages(outgoing, shown([entry(12, "pi.assistant")]), true)),
    ).toEqual(["a:sent", "b:queued"]);
    // b's input is listed in the server's queue; a's entry is placed.
    expect(
      pendingMessages(
        outgoing,
        shown([entry(13, "alex.user", { requestId: "a" })], ["8"]),
        true,
      ),
    ).toEqual([]);
  });

  it("matches a delayed send's entry even before its answer arrives", () => {
    // The worker placed the message, but the send's answer is still in flight.
    expect(
      pendingMessages(
        [message("a")],
        shown([entry(5, "alex.user", { requestId: "a" })]),
        false,
      ),
    ).toEqual([]);
  });
});
