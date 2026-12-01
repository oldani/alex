import { Search } from "@plugins/search/contract";
import { contract } from "@/lib/chord/primitives";
import { context, owner, ready, type Chord } from "./chord";

export type SearchData = ReturnType<typeof chordSearch>;

export function chordSearch(chord: Chord) {
  const held = contract(chord, Search, () => ({}));
  return {
    /** Conversations whose title or project matches `query`; recent ones for an empty query. */
    conversations: async (query: string, signal?: AbortSignal) =>
      owner(await ready(held.ref)).search(
        { query, mode: "conversations" },
        context(signal),
      ),
    /** Conversations and messages matching `query`, best message matches first. */
    everything: async (query: string, signal?: AbortSignal) =>
      owner(await ready(held.ref)).search({ query }, context(signal)),
  };
}
