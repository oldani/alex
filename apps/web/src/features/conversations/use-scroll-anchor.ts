import { useEffect, useRef } from "react";
import { usePageState } from "@earendil-works/chord/react";
import {
  useMessageScroller,
  useMessageScrollerScrollable,
  useMessageScrollerVisibility,
} from "@shadcn/react/message-scroller";

/** Pages of earlier history restoration loads at most, so a deleted anchor can't page the whole conversation. */
const MAX_PAGES = 20;

/**
 * Keeps the transcript's scroll anchor per conversation in page state: a remount (a reconnect, a route change and
 * back) returns to the message that was in view, unless the reader was at the end, where auto-scroll keeps them.
 * The target stays until it is shown: earlier history is loaded while the anchor is older than the loaded window, and
 * nothing overwrites the saved anchor meanwhile. Inside the transcript's `MessageScrollerProvider`.
 */
export function useScrollAnchor(transcript: {
  id: string | undefined;
  /** The rendered items' keys (a user message's key is its entry ID). */
  keys: readonly string[];
  /** The oldest loaded entry, and whether there is history before it. */
  oldest: number | undefined;
  hasEarlier: boolean;
  loadEarlier: (() => Promise<void>) | undefined;
  /** Skip restoring the saved anchor (a search hit is shown instead). */
  skipRestore?: boolean;
}) {
  const { id, keys, oldest, hasEarlier, loadEarlier, skipRestore } = transcript;
  const [anchor, setAnchor] = usePageState<string | null>(
    `alex.transcript.anchor:${id ?? "none"}`,
    null,
  );
  const { currentAnchorId } = useMessageScrollerVisibility();
  const { end } = useMessageScrollerScrollable();
  const { scrollToMessage } = useMessageScroller();
  // The anchor to restore, kept until it is shown or can't be; `undefined` once restoration is over.
  const target = useRef<string | null | undefined>(
    skipRestore ? undefined : anchor,
  );
  const pages = useRef(0);
  const loading = useRef(false);
  useEffect(() => {
    const wanted = target.current;
    if (wanted === undefined || !keys.length) return;
    if (wanted === null || !/^[0-9]+$/.test(wanted)) {
      // Nothing saved (the end), or an outgoing message's key that no longer exists.
      target.current = undefined;
      return;
    }
    if (keys.includes(wanted)) {
      if (scrollToMessage(wanted, { align: "start" }))
        target.current = undefined;
      return;
    }
    const older = oldest !== undefined && Number(wanted) < oldest;
    if (!older || !hasEarlier || !loadEarlier || pages.current >= MAX_PAGES) {
      target.current = undefined;
      return;
    }
    if (loading.current) return;
    loading.current = true;
    pages.current++;
    void loadEarlier().finally(() => {
      loading.current = false;
    });
  }, [keys, oldest, hasEarlier, loadEarlier, scrollToMessage]);
  useEffect(() => {
    if (target.current !== undefined) return;
    setAnchor(end ? currentAnchorId : null);
  }, [currentAnchorId, end, setAnchor]);
}
