import { createRoot, createSignal, flush } from "solid-js";
import { describe, expect, it } from "vitest";
import type { EntriesQuery } from "@/data/chat";
import type { Entry } from "@/data/conversation-view";
import { createTranscriptWindow } from "./transcript-window";

const entry = (id: number): Entry => ({
  id,
  conversationId: 1,
  kind: "message",
  model: [{ role: "user", content: `m${id}`, timestamp: id }],
});
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => entry(from + i));
/** The worker's live window: its newest entries, after `before`. */
const window = (from: number, to: number) => ({
  conversation: { id: 1 },
  entries: range(from, to),
  before: from - 1,
  docs: {},
});

describe("transcript window", () => {
  it("loads the history around a search hit, keeping what arrived while it loaded", async () => {
    const all = range(1, 101);
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const read = async (query: EntriesQuery) => {
      await gate;
      const descending = query.order === "descending";
      const matching = all.filter(
        (e) =>
          (query.min === undefined || e.id >= Number(query.min)) &&
          (query.max === undefined || e.id <= Number(query.max)),
      );
      const ordered = descending ? matching.toReversed() : matching;
      const items = ordered.slice(0, query.limit);
      return {
        items,
        ...(ordered.length > query.limit ? { next: "more" } : {}),
      };
    };
    const { shown, setLive } = createRoot(() => {
      const [live, setLive] = createSignal<unknown>(window(91, 100), {
        ownedWrite: true,
      });
      const shown = createTranscriptWindow(
        { entries: () => read, view: live, error: () => "" },
        () => undefined,
      );
      return { shown, setLive };
    });
    flush();
    const ids = () =>
      (shown.view()?.items ?? []).flatMap((item) =>
        item.kind === "entry" ? [item.entry.id] : [],
      );
    expect(ids()).toEqual(range(91, 100).map((e) => e.id));

    const loading = shown.loadAround(30);
    // A new message arrives while the history loads.
    setLive(window(92, 101));
    flush();
    release();
    await loading;
    flush();

    expect(ids()).toEqual([
      ...range(6, 55).map((e) => e.id),
      ...range(91, 101).map((e) => e.id),
    ]);
    const kinds = (shown.view()?.items ?? []).map((item) => item.kind);
    expect(kinds.filter((kind) => kind === "gap").length).toBe(1);
  });
});
