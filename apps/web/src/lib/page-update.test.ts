// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { outboxOf } from "@/features/composer/outbox";
import { PageUpdate, pageSettled, subscribePageSettled } from "./page-update";

const updates: PageUpdate[] = [];
function pageUpdate(running: string | null = "old") {
  const reload = vi.fn();
  const update = new PageUpdate({
    running,
    reload,
    settled: pageSettled,
    subscribe: subscribePageSettled,
  });
  updates.push(update);
  return { update, reload };
}

afterEach(() => {
  for (const update of updates.splice(0)) update.dispose();
});

describe("page updates", () => {
  it("reloads at once onto a new build when nothing is unsaved", () => {
    const { update, reload } = pageUpdate();
    update.offer("old");
    update.offer(null);
    expect(reload).not.toHaveBeenCalled();
    update.offer("new");
    expect(reload).toHaveBeenCalledOnce();
  });

  it("never reloads under the dev server", () => {
    const { update, reload } = pageUpdate(null);
    update.offer("new");
    expect(reload).not.toHaveBeenCalled();
  });

  it("waits while a message isn't accepted, then reloads", async () => {
    const outbox = outboxOf("conversation");
    outbox.add({
      id: "message",
      text: "Hello",
      whenBusy: "steer",
      item: { kind: "user", key: "outgoing:message", content: "Hello" },
    });
    const { update, reload } = pageUpdate();
    update.offer("new");
    expect(reload).not.toHaveBeenCalled();
    let accept: (value: { submissionId: string }) => void = () => {};
    outbox.connect({
      send: () => new Promise((resolve) => (accept = resolve)),
      refused: () => false,
      restore: () => {},
    });
    expect(reload).not.toHaveBeenCalled();
    accept({ submissionId: "1" });
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
    outbox.remove("message");
  });
});
