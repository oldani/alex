import { afterEach, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { ConversationTranscript } from "@/lib/conversation-transcript";
import { entryLoader } from "./transcript-loader";
import { viewValidator } from "./schemas";
afterEach(() => vi.unstubAllGlobals());
it("loads multiple earlier pages and fills reconnect gaps without losing the next-page signal", async () => {
  const entries = Array.from({ length: 160 }, (_, index) => ({
    id: index + 1,
    conversationId: 1,
    kind: "pi.user",
    model: [{ role: "user", content: String(index), timestamp: 0 }],
  }));
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      urls.push(path);
      const query = new URL(path, "http://localhost").searchParams;
      const candidates = entries.filter(
        (entry) =>
          entry.id <= Number(query.get("max") ?? Infinity) &&
          entry.id >= Number(query.get("min") ?? 0),
      );
      if (query.get("order") !== "ascending") candidates.reverse();
      const limit = Number(query.get("limit"));
      const items = candidates.slice(0, limit);
      return Response.json({
        items,
        ...(candidates.length > limit
          ? { next: String(items.at(-1)?.id) }
          : {}),
      });
    }),
  );
  const transcript = new ConversationTranscript(entryLoader("1"), {
    pageSize: 30,
  });
  const input = {
    conversation: { id: 1 },
    entries: entries.slice(100, 110),
    before: 100,
    docs: {},
  };
  if (!viewValidator.check(input)) throw new Error("Invalid fixture");
  let view = transcript.merge(input);
  while (view.items[0]?.kind === "earlier")
    view = await transcript.loadEarlier(BACKGROUND_CONTEXT);
  expect(view.items.filter((item) => item.kind === "entry")).toHaveLength(110);
  expect(urls.length).toBe(4);
  const reconnect = { ...input, entries: entries.slice(150), before: 150 };
  if (!viewValidator.check(reconnect)) throw new Error("Invalid fixture");
  view = transcript.merge(reconnect);
  let gap = view.items.find((item) => item.kind === "gap");
  expect(gap).toBeDefined();
  while (gap) {
    view = await transcript.fillGap(gap, BACKGROUND_CONTEXT);
    gap = view.items.find((item) => item.kind === "gap");
  }
  expect(view.items.filter((item) => item.kind === "entry")).toHaveLength(160);
  expect(urls.some((url) => url.includes("order=ascending"))).toBe(true);
});
