import { describe, expect, it } from "vitest";
import { initialSync, receive, saved } from "./draft-sync";

describe("draft sync", () => {
  it("starts an empty composer from the server's draft", () => {
    const { adopt } = receive(
      initialSync,
      { text: "From the PC", updatedAt: 5 },
      "",
    );
    expect(adopt).toBe("From the PC");
  });

  it("adopts a newer revision whose text repeats an earlier one", () => {
    let sync = receive(initialSync, { text: "hello", updatedAt: 1 }, "").sync;
    sync = receive(sync, { text: "", updatedAt: 2 }, "hello").sync;
    // The composer was cleared by the server (a send); another device types "hello" again.
    const next = receive(sync, { text: "hello", updatedAt: 3 }, "");
    expect(next.adopt).toBe("hello");
  });

  it("keeps unsaved local edits over a newer revision", () => {
    const sync = saved(initialSync, "draft");
    const { adopt, sync: after } = receive(
      sync,
      { text: "other device", updatedAt: 4 },
      "draft, edited",
    );
    expect(adopt).toBeUndefined();
    expect(after.acknowledged).toBe(4);
  });

  it("does not refill the composer with its own save or an old revision", () => {
    let sync = saved(initialSync, "mine");
    const own = receive(sync, { text: "mine", updatedAt: 6 }, "mine");
    expect(own.adopt).toBeUndefined();
    sync = own.sync;
    expect(
      receive(sync, { text: "older", updatedAt: 5 }, "mine").adopt,
    ).toBeUndefined();
  });
});
