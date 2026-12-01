import { createMemo, createRoot, createSignal, flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { createRightPanel } from "./right-panel";

function setup(options: { phone?: boolean } = {}) {
  return createRoot(() => {
    const [open, setOpen] = createSignal(false);
    const [conversationId, setConversationId] = createSignal<string>();
    const [starting, setStarting] = createSignal(false);
    const phone = createMemo(() => !!options.phone);
    const panel = createRightPanel({
      layout: {
        isPhone: phone,
        panelOpen: open,
        openPanel: () => setOpen(true),
        closePanel: () => setOpen(false),
        closeDrawers: () => setOpen(false),
      },
      route: { conversationId, starting },
    });
    return { panel, open, setConversationId, setStarting };
  });
}

describe("right panel", () => {
  it("opens again on the folder panel used last", () => {
    const { panel, open, setConversationId } = setup();
    setConversationId("c1");
    panel.show({ kind: "files" });
    panel.show({ kind: "activity" });
    flush();
    expect(panel.showing("activity")).toBe(true);
    panel.close();
    flush();
    expect(open()).toBe(false);
    expect(panel.aside()).toEqual({ kind: "files" });
  });

  it("shows the folder panel used last while the conversation is starting, or off its page", () => {
    const { panel, setConversationId, setStarting } = setup();
    setConversationId("c1");
    setStarting(true);
    panel.show({ kind: "files" });
    panel.show({ kind: "reviews" });
    flush();
    expect(panel.shownKind()).toBe("files");
    setStarting(false);
    flush();
    expect(panel.shownKind()).toBe("reviews");
    setConversationId(undefined);
    flush();
    expect(panel.shownKind()).toBe("files");
  });

  it("closes Activity when the owner switches conversations", () => {
    const { panel, open, setConversationId } = setup();
    setConversationId("c1");
    flush();
    panel.show({ kind: "activity", call: "t1" });
    flush();
    setConversationId("c2");
    flush();
    expect(open()).toBe(false);
    expect(panel.aside()).toEqual({ kind: "changes" });
  });

  it("puts a full-screen artifact over the page on a phone, closing the drawer", () => {
    const { panel, open, setConversationId } = setup({ phone: true });
    setConversationId("c1");
    panel.show({ kind: "files" });
    flush();
    expect(open()).toBe(true);
    panel.show({ kind: "artifacts", id: "a1", full: true });
    flush();
    expect(open()).toBe(false);
    expect(panel.fullScreen()).toBe(true);
  });
});
