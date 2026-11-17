import { usePageState } from "@earendil-works/chord/react";

/** A search hit to show: the conversation page switches to its branch, loads around it, and scrolls to it once. */
export type SearchTarget = {
  conversation: string;
  entryId: number;
  branch: number;
};

/** The hit the page should scroll to, shared by the sidebar (which sets it) and the transcript (which clears it). */
export const useSearchTarget = () =>
  usePageState<SearchTarget | null>("alex.search.target", null);
