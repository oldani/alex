import type { EntryLoader } from "@earendil-works/pi-durable";
import { api } from "@/lib/api";
import { entriesValidator } from "./schemas";
export function entryLoader(id: string): EntryLoader {
  return async (query, limit) => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (query.minEntryId !== undefined)
      params.set("after", String(Number(query.minEntryId) - 1));
    if (query.maxEntryId !== undefined)
      params.set("before", String(Number(query.maxEntryId) + 1));
    const page = await api<unknown>(
      "GET",
      `/api/conversations/${encodeURIComponent(id)}/entries?${params}`,
    );
    if (!entriesValidator.check(page))
      throw new Error("Invalid conversation entries");
    // The transcript checks cursor presence, but always loads using entry bounds.
    return {
      items: page.items,
      ...(page.next ? { next: { bound: page.next } } : {}),
    };
  };
}
