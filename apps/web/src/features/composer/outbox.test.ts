// Ported from pi/apps/p2/test/p2/outbox.test.ts (MIT).
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GIVE_UP,
  Outbox,
  retryDelay,
  type Outgoing,
  type Sender,
} from "./outbox";

const message = (id: string): Outgoing => ({
  id,
  text: `text ${id}`,
  draft: { text: `text ${id}`, comments: [] },
  whenBusy: "steer",
  item: { kind: "user", key: `outgoing:${id}`, content: `text ${id}` },
});
const ids = (outbox: Outbox) => outbox.snapshot().map((entry) => entry.id);
/** A sender recording what it sent; `fail` decides per call what goes wrong. */
function sender(
  fail: (id: string, call: number) => "refuse" | "drop" | undefined = () =>
    undefined,
) {
  const sent: string[] = [];
  const restored: string[] = [];
  let calls = 0;
  const value: Sender = {
    send: async (outgoing) => {
      const outcome = fail(outgoing.id, ++calls);
      if (outcome === "refuse") throw new Error("refused");
      if (outcome === "drop") throw new Error("connection lost");
      sent.push(outgoing.id);
      return { submissionId: String(sent.length) };
    },
    refused: (error) => error instanceof Error && error.message === "refused",
    restore: (outgoing) => restored.push(outgoing.id),
  };
  return { value, sent, restored, calls: () => calls };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("outbox", () => {
  it("keeps messages until a sender connects, then sends them in order, one at a time", async () => {
    vi.useFakeTimers();
    const outbox = new Outbox();
    outbox.add(message("a"));
    outbox.add(message("b"));
    await vi.advanceTimersByTimeAsync(0);
    expect(ids(outbox)).toEqual(["a", "b"]);
    let inFlight = 0;
    let most = 0;
    const order: string[] = [];
    outbox.connect({
      send: async (outgoing) => {
        most = Math.max(most, ++inFlight);
        await new Promise((resolve) => setTimeout(resolve, 10));
        inFlight--;
        order.push(outgoing.id);
        return { submissionId: outgoing.id };
      },
      refused: () => false,
      restore: () => {},
    });
    await vi.advanceTimersByTimeAsync(50);
    expect(order).toEqual(["a", "b"]);
    expect(most).toBe(1);
  });

  it("retries a dropped send with backoff and the same request ID", async () => {
    vi.useFakeTimers();
    const outbox = new Outbox();
    const tries: number[] = [];
    const { value, sent } = sender((_, call) => {
      tries.push(Date.now());
      return call <= 3 ? "drop" : undefined;
    });
    outbox.connect(value);
    outbox.add(message("a"));
    await vi.advanceTimersByTimeAsync(0);
    expect(tries).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(retryDelay(0));
    expect(tries).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(retryDelay(1));
    expect(tries).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(retryDelay(2));
    expect(sent).toEqual(["a"]);
    expect(tries.slice(1).map((at, index) => at - (tries[index] ?? 0))).toEqual(
      [500, 1000, 2000],
    );
    expect(retryDelay(10)).toBe(10_000);
  });

  it("gives a message back after six failures while connected", async () => {
    const outbox = new Outbox({ retryDelay: () => 1, shownAtMost: 50 });
    const { value, restored, calls } = sender(() => "drop");
    outbox.connect(value);
    outbox.add(message("a"));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(calls()).toBe(GIVE_UP);
    expect(restored).toEqual(["a"]);
    expect(outbox.snapshot()).toEqual([]);
  });

  it("puts a refused message back into the composer and sends the next", async () => {
    const outbox = new Outbox({ retryDelay: () => 1, shownAtMost: 50 });
    const { value, sent, restored } = sender((id, call) =>
      id === "a" && call === 1 ? "drop" : id === "b" ? "refuse" : undefined,
    );
    outbox.connect(value);
    outbox.add(message("a"));
    outbox.add(message("b"));
    outbox.add(message("c"));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(sent).toEqual(["a", "c"]);
    expect(restored).toEqual(["b"]);
  });

  it("lets Stop take back unsent messages, not the one being sent", async () => {
    const outbox = new Outbox({ shownAtMost: 50 });
    let release: () => void = () => {};
    outbox.connect({
      send: () =>
        new Promise((resolve) => {
          release = () => resolve({ submissionId: "1" });
        }),
      refused: () => false,
      restore: () => {},
    });
    outbox.add(message("a"));
    outbox.add(message("b"));
    await Promise.resolve();
    expect(outbox.takeUnsent().map((entry) => entry.id)).toEqual(["b"]);
    release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ids(outbox)).toEqual(["a"]);
  });

  it("keeps an accepted message until the transcript shows it, or ten seconds", async () => {
    vi.useFakeTimers();
    const outbox = new Outbox();
    const { value } = sender();
    outbox.connect(value);
    outbox.add(message("a"));
    outbox.add(message("b"));
    await vi.advanceTimersByTimeAsync(0);
    expect(outbox.snapshot().map((entry) => entry.sent?.submissionId)).toEqual([
      "1",
      "2",
    ]);
    outbox.settle((entry) => entry.id === "a");
    expect(ids(outbox)).toEqual(["b"]);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(ids(outbox)).toEqual(["b"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(ids(outbox)).toEqual([]);
  });
});
