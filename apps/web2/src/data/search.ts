import { Search, type SearchResults } from "@plugins/search/contract";
import { contract } from "@/lib/chord/primitives";
import { context, owner, ready, type Chord } from "./chord";

export type SearchData = {
  /** Conversations whose title or project matches `query`; recent ones for an empty query. */
  conversations(query: string, signal?: AbortSignal): Promise<SearchResults>;
  /** Conversations and messages matching `query`, best message matches first. */
  everything(query: string, signal?: AbortSignal): Promise<SearchResults>;
};

export function chordSearch(chord: Chord): SearchData {
  const held = contract(chord, Search, () => ({}));
  return {
    conversations: async (query, signal) =>
      owner(await ready(held.ref)).search(
        { query, mode: "conversations" },
        context(signal),
      ),
    everything: async (query, signal) =>
      owner(await ready(held.ref)).search({ query }, context(signal)),
  };
}
