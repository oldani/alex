import {
  ConversationTranscript,
  type ConversationView,
  type EntryLoader,
} from "@earendil-works/pi-durable";
import type { ChatBranches } from "@plugins/chat/contract";
import { createEffect, createMemo, createSignal } from "solid-js";
import {
  UNREADABLE,
  type BranchView,
  type Gap,
} from "@/data/conversation-view";

/** Entries loaded on each side of a search hit. */
const AROUND = 25;

/**
 * What the page shows of the current branch: every entry it holds, merged from the worker's live window and the pages
 * it loaded earlier, with gaps between them. One cache per branch hold, so two branches never mix, and a page that
 * lands after a switch is dropped; during a switch the previous branch stays shown until the new one has a first view.
 */
export function createTranscriptWindow(
  branch: {
    /** The held branch's entries, checked; a new loader for each hold. */
    load: () => EntryLoader | undefined;
    /** The live window, checked; `undefined` while there's none, or none this page can read. */
    view: () => ConversationView | undefined;
    /** What loads run in. */
    context: Parameters<EntryLoader>[2];
    /** The worker sent a live window this page can't read. */
    unreadable: () => boolean;
    /** Why the branch's hold failed; "" while it holds. */
    error: () => string;
  },
  branches: () => ChatBranches | undefined,
) {
  const cache = createMemo(() => {
    const load = branch.load();
    return load && { load, transcript: new ConversationTranscript(load) };
  });
  const [view, setView] = createSignal<BranchView | undefined>(undefined, {
    ownedWrite: true,
  });
  const publish = (
    held: ConversationTranscript,
    merged: ReturnType<ConversationTranscript["merge"]>,
  ) =>
    setView({
      branch: merged.conversation.id,
      items: merged.items as BranchView["items"],
      docs: merged.docs as BranchView["docs"],
      newest: held.newest,
    });
  createEffect(
    () => ({ live: branch.view(), held: cache() }),
    ({ live, held }) => {
      if (live && held) publish(held.transcript, held.transcript.merge(live));
    },
  );
  const page = async (
    read: (
      held: ConversationTranscript,
    ) => ReturnType<ConversationTranscript["loadEarlier"]>,
  ) => {
    const held = cache();
    if (!held) return;
    const merged = await read(held.transcript);
    if (cache() === held) publish(held.transcript, merged);
  };
  return {
    /** The branch shown. During a switch it stays the previous one until the new one has a first view. */
    view: view as () => BranchView | undefined,
    /** A switch underway: the branch that becomes current, and why it can't load yet. */
    switching: () => {
      const next = branches()?.current;
      const now = view()?.branch;
      if (next === undefined || now === undefined || String(now) === next)
        return undefined;
      return { branch: next, error: branch.error() };
    },
    /** Why the shown branch's transcript can't follow its worker now; "" while it does. */
    transcriptError: () =>
      branch.unreadable() ? UNREADABLE : view() ? branch.error() : "",
    loadEarlier: () => page((held) => held.loadEarlier(branch.context)),
    fillGap: (gap: Gap) => page((held) => held.fillGap(gap, branch.context)),
    /** Loads the entries around `entry` (a search hit far back), leaving gaps to what the page held. */
    async loadAround(entry: number) {
      const held = cache();
      if (!held) return;
      const [earlier, later] = await Promise.all([
        held.load(
          { maxEntryId: entry as never, order: "descending" },
          AROUND,
          branch.context,
        ),
        held.load(
          { minEntryId: (entry + 1) as never, order: "ascending" },
          AROUND,
          branch.context,
        ),
      ]);
      // The newest view of the same hold, read now: what arrived while this loaded (a run, the queue) stays.
      const live = branch.view();
      if (cache() !== held || !live) return;
      const around = [...[...earlier.items].reverse(), ...later.items];
      const oldest = around[0];
      if (oldest) {
        // The view's own `before` belongs to its window: without an earlier page, this one starts the conversation.
        const { before: _before, ...rest } = live;
        held.transcript.merge({
          ...rest,
          entries: around,
          ...(earlier.next ? { before: (oldest.id - 1) as never } : {}),
        });
      }
      publish(held.transcript, held.transcript.merge(live));
    },
  };
}
