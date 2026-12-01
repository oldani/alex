import { PluginError } from "@earendil-works/chord";
import { describe, expect, it } from "vitest";
import { receiveDraft } from "./conversation";
import {
  createOutbox,
  GIVE_UP,
  initialOutbox,
  step,
  type OutboxEffect,
  type OutboxEvent,
  type OutboxState,
  type Outgoing,
} from "./outbox";

const until = async (check: () => boolean) => {
  for (let i = 0; i < 100 && !check(); i++)
    await new Promise((resolve) => setTimeout(resolve, 0));
};

const message = (id: string, extra: Partial<Outgoing> = {}): Outgoing => ({
  id,
  text: id,
  whenBusy: "steer",
  ...extra,
});

/** Runs `events` from the initial state, collecting every effect. */
function run(events: OutboxEvent[], from: OutboxState = initialOutbox) {
  let state = from;
  const effects: OutboxEffect[] = [];
  for (const event of events) {
    const next = step(state, event);
    state = next.state;
    effects.push(...next.effects);
  }
  return { state, effects };
}

describe("outbox", () => {
  it("sends one message at a time, in order, and only while connected", () => {
    const { state, effects } = run([
      { type: "add", message: message("r1") },
      { type: "add", message: message("r2") },
      { type: "connected" },
      { type: "answered", id: "r1", sent: { submissionId: "7" } },
    ]);
    expect(
      effects.filter((e) => e.kind === "send").map((e) => e.message.id),
    ).toEqual(["r1", "r2"]);
    expect(state.inFlight).toBe("r2");
    expect(state.messages[0]?.sent).toEqual({ submissionId: "7" });
  });

  it("sends a message again with the same request ID after a lost answer", () => {
    const { effects } = run([
      { type: "connected" },
      { type: "add", message: message("r1") },
      {
        type: "failed",
        id: "r1",
        error: new Error("socket closed"),
        refused: false,
      },
      { type: "retry" },
    ]);
    expect(effects.map((e) => e.kind)).toEqual(["send", "wait", "send"]);
    expect(
      effects.filter((e) => e.kind === "send").map((e) => e.message.id),
    ).toEqual(["r1", "r1"]);
  });

  it("gives a refused message back, or one that failed GIVE_UP times, and sends the next", () => {
    const refused = run([
      { type: "connected" },
      { type: "add", message: message("r1") },
      { type: "add", message: message("r2") },
      { type: "failed", id: "r1", error: "no", refused: true },
    ]);
    expect(refused.effects.map((e) => e.kind)).toEqual([
      "send",
      "restore",
      "send",
    ]);
    expect(refused.state.messages.map((m) => m.id)).toEqual(["r2"]);

    const lost = {
      type: "failed",
      id: "r1",
      error: "lost",
      refused: false,
    } as const;
    const tries = run([
      { type: "connected" },
      { type: "add", message: message("r1") },
      ...Array.from({ length: GIVE_UP - 1 }, () => [
        lost,
        { type: "retry" } as const,
      ]).flat(),
      lost,
    ]);
    expect(tries.effects.at(-1)?.kind).toBe("restore");
    expect(tries.state.messages).toEqual([]);
  });

  it("gives Stop what isn't sent, but not the message in flight", () => {
    const { state, effects } = run([
      { type: "connected" },
      { type: "add", message: message("r1") },
      { type: "add", message: message("r2") },
      { type: "take-unsent" },
    ]);
    const taken = effects.find((e) => e.kind === "taken");
    expect(taken?.kind === "taken" && taken.messages.map((m) => m.id)).toEqual([
      "r2",
    ]);
    expect(state.messages.map((m) => m.id)).toEqual(["r1"]);
  });

  it("drives the sends and the retry timer", async () => {
    const outbox = createOutbox({ retryDelay: () => 0, shownAtMost: 60_000 });
    const sent: string[] = [];
    const restored: Outgoing[] = [];
    outbox.connect({
      send: async (next) => {
        sent.push(next.id);
        if (next.id === "r2")
          throw new PluginError("model_unavailable", "Pick another model");
        if (sent.length === 1) throw new Error("socket closed");
        return { submissionId: "7" };
      },
      restore: (next) => restored.push(next),
    });
    outbox.add(message("r1"));
    outbox.add(message("r2", { typed: "Hi" }));
    await until(() => restored.length > 0);
    expect(sent).toEqual(["r1", "r1", "r2"]);
    expect(restored.map((m) => m.id)).toEqual(["r2"]);
    expect(outbox.messages().map((m) => m.id)).toEqual(["r1"]);
  });
});

describe("receiveDraft", () => {
  it("adopts another device's draft, unless this one has unsaved typing", () => {
    const sync = { acknowledged: 1, base: "old" };
    expect(
      receiveDraft(sync, { text: "theirs", updatedAt: 2 }, "old").adopt,
    ).toBe("theirs");
    expect(
      receiveDraft(sync, { text: "theirs", updatedAt: 2 }, "mine").adopt,
    ).toBeUndefined();
  });
});
