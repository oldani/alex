import { PluginError } from "@earendil-works/chord";
import { describe, expect, it } from "vitest";
import { receiveDraft } from "./conversation";
import { createOutbox, type Outgoing } from "./outbox";

const until = async (check: () => boolean) => {
  for (let i = 0; i < 100 && !check(); i++)
    await new Promise((resolve) => setTimeout(resolve, 0));
};

describe("outbox", () => {
  it("sends a message again with the same request ID after a lost answer", async () => {
    const outbox = createOutbox({ retryDelay: () => 0, shownAtMost: 60_000 });
    const sent: string[] = [];
    outbox.connect({
      send: async (message) => {
        sent.push(message.id);
        if (sent.length === 1) throw new Error("socket closed");
        return { submissionId: "7" };
      },
      restore: () => {},
    });
    outbox.add({ id: "r1", text: "Hi", whenBusy: "steer" });
    await until(() => outbox.messages().some((m) => m.sent));
    expect(sent).toEqual(["r1", "r1"]);
  });

  it("gives a refused message back, and keeps the ones not sent for Stop", async () => {
    const outbox = createOutbox({ retryDelay: () => 0 });
    const restored: Outgoing[] = [];
    outbox.add({ id: "queued", text: "Later", whenBusy: "followUp" });
    expect(outbox.takeUnsent().map((m) => m.text)).toEqual(["Later"]);
    outbox.connect({
      send: async () => {
        throw new PluginError("model_unavailable", "Pick another model");
      },
      restore: (message) => restored.push(message),
    });
    outbox.add({ id: "r2", text: "Hi", typed: "Hi", whenBusy: "steer" });
    await until(() => restored.length > 0);
    expect(restored.map((m) => m.id)).toEqual(["r2"]);
    expect(outbox.messages()).toEqual([]);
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
