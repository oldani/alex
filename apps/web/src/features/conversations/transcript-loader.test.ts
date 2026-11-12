import { expect, it } from "vitest";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { ConversationTranscript } from "@/lib/conversation-transcript";
import { entryLoader, loadAround } from "./transcript-loader";
import { viewValidator, entriesValidator } from "./schemas";
import type { EntriesQuery } from "@plugins/chat/contract";
it("pages through Chat and fills reconnect gaps without losing the next-page signal", async () => {
  const raw = Array.from({ length: 160 }, (_, index) => ({
    id: index + 1,
    conversationId: 1,
    kind: "pi.user",
    model: [{ role: "user", content: String(index), timestamp: 0 }],
  }));
  const calls: EntriesQuery[] = [];
  const chat = {
    entries: async (query: EntriesQuery) => {
      calls.push(query);
      const candidates = raw.filter(
        (e) =>
          e.id <= Number(query.max ?? Infinity) &&
          e.id >= Number(query.min ?? 0),
      );
      if (query.order !== "ascending") candidates.reverse();
      const items = candidates.slice(0, query.limit);
      const page = {
        items,
        ...(candidates.length > (query.limit ?? 50)
          ? {
              next: String(
                (items.at(-1)?.id ?? 0) +
                  (query.order === "ascending" ? 1 : -1),
              ),
            }
          : {}),
      };
      if (!entriesValidator.check(page)) throw new Error("Invalid fixture");
      return page;
    },
  };
  const transcript = new ConversationTranscript(entryLoader(chat), {
    pageSize: 30,
  });
  const input = {
    conversation: { id: 1 },
    entries: raw.slice(100, 110),
    before: 100,
    docs: {},
  };
  if (!viewValidator.check(input)) throw new Error("Invalid fixture");
  let view = transcript.merge(input);
  while (view.items[0]?.kind === "earlier")
    view = await transcript.loadEarlier(BACKGROUND_CONTEXT);
  expect(view.items.filter((item) => item.kind === "entry")).toHaveLength(110);
  expect(calls).toHaveLength(4);
  const reconnect = { ...input, entries: raw.slice(150), before: 150 };
  if (!viewValidator.check(reconnect)) throw new Error("Invalid fixture");
  view = transcript.merge(reconnect);
  let gap = view.items.find((item) => item.kind === "gap");
  expect(gap).toBeDefined();
  while (gap) {
    view = await transcript.fillGap(gap, BACKGROUND_CONTEXT);
    gap = view.items.find((item) => item.kind === "gap");
  }
  expect(view.items.filter((item) => item.kind === "entry")).toHaveLength(160);
  expect(calls.some((query) => query.order === "ascending")).toBe(true);
});

it("loads the entries around a search hit far back, with gaps to what was held", async () => {
  const raw = Array.from({ length: 300 }, (_, index) => ({
    id: index + 1,
    conversationId: 1,
    kind: "pi.user",
    model: [{ role: "user", content: String(index), timestamp: 0 }],
  }));
  const chat = {
    entries: async (query: EntriesQuery) => {
      const candidates = raw.filter(
        (e) =>
          e.id <= Number(query.max ?? Infinity) &&
          e.id >= Number(query.min ?? 0),
      );
      if (query.order !== "ascending") candidates.reverse();
      const items = candidates.slice(0, query.limit);
      const page = {
        items,
        ...(candidates.length > (query.limit ?? 50)
          ? {
              next: String(
                (items.at(-1)?.id ?? 0) +
                  (query.order === "ascending" ? 1 : -1),
              ),
            }
          : {}),
      };
      if (!entriesValidator.check(page)) throw new Error("Invalid fixture");
      return page;
    },
  };
  const transcript = new ConversationTranscript(entryLoader(chat));
  const view = {
    conversation: { id: 1 },
    entries: raw.slice(250),
    before: 250,
    docs: {},
  };
  if (!viewValidator.check(view)) throw new Error("Invalid fixture");
  transcript.merge(view);
  const around = await loadAround(
    transcript,
    chat,
    view,
    100,
    BACKGROUND_CONTEXT,
  );
  const ids = around.items.flatMap((item) =>
    item.kind === "entry" ? [item.entry.id] : [],
  );
  expect(ids).toContain(100);
  expect(ids.at(-1)).toBe(300);
  expect(around.items[0]?.kind).toBe("earlier");
  expect(around.items.filter((item) => item.kind === "gap")).toHaveLength(1);
  // The view still advances the transcript after the jump.
  const next = {
    ...view,
    entries: [...raw.slice(251), { ...raw[0], id: 301 }],
  };
  if (!viewValidator.check(next)) throw new Error("Invalid fixture");
  expect(
    transcript
      .merge(next)
      .items.some((item) => item.kind === "entry" && item.entry.id === 301),
  ).toBe(true);
});

it("a hit within the first entries starts the transcript: nothing earlier is offered", async () => {
  const raw = Array.from({ length: 300 }, (_, index) => ({
    id: index + 1,
    conversationId: 1,
    kind: "pi.user",
    model: [{ role: "user", content: String(index), timestamp: 0 }],
  }));
  const calls: EntriesQuery[] = [];
  const chat = {
    entries: async (query: EntriesQuery) => {
      calls.push(query);
      const candidates = raw.filter(
        (e) =>
          e.id <= Number(query.max ?? Infinity) &&
          e.id >= Number(query.min ?? 0),
      );
      if (query.order !== "ascending") candidates.reverse();
      const items = candidates.slice(0, query.limit);
      const page = {
        items,
        ...(candidates.length > (query.limit ?? 50)
          ? {
              next: String(
                (items.at(-1)?.id ?? 0) +
                  (query.order === "ascending" ? 1 : -1),
              ),
            }
          : {}),
      };
      if (!entriesValidator.check(page)) throw new Error("Invalid fixture");
      return page;
    },
  };
  const transcript = new ConversationTranscript(entryLoader(chat));
  const view = {
    conversation: { id: 1 },
    entries: raw.slice(250),
    before: 250,
    docs: {},
  };
  if (!viewValidator.check(view)) throw new Error("Invalid fixture");
  transcript.merge(view);
  const around = await loadAround(
    transcript,
    chat,
    view,
    10,
    BACKGROUND_CONTEXT,
  );
  const ids = around.items.flatMap((item) =>
    item.kind === "entry" ? [item.entry.id] : [],
  );
  expect(ids[0]).toBe(1);
  expect(around.items[0]?.kind).toBe("entry");
  expect(around.items.some((item) => item.kind === "earlier")).toBe(false);
  // The rest is one gap, filled forwards; nothing pages backwards from entry 250.
  calls.length = 0;
  const gap = around.items.find((item) => item.kind === "gap");
  expect(gap).toBeDefined();
  if (gap?.kind === "gap") await transcript.fillGap(gap, BACKGROUND_CONTEXT);
  expect(calls.every((query) => query.order === "ascending")).toBe(true);
});
