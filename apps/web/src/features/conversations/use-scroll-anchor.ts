import { useEffect, useRef } from "react";
import { usePageState } from "@earendil-works/chord/react";
import {
  useMessageScroller,
  useMessageScrollerScrollable,
  useMessageScrollerVisibility,
} from "@shadcn/react/message-scroller";

/**
 * Keeps the transcript's scroll anchor per conversation in page state: a remount (a reconnect, a route change and
 * back) returns to the message that was in view, unless the reader was at the end, where auto-scroll keeps them.
 * Inside the transcript's `MessageScrollerProvider`; `ready` once the transcript has items.
 */
export function useScrollAnchor(id: string | undefined, ready: boolean) {
  const [anchor, setAnchor] = usePageState<string | null>(
    `alex.transcript.anchor:${id ?? "none"}`,
    null,
  );
  const { currentAnchorId } = useMessageScrollerVisibility();
  const { end } = useMessageScrollerScrollable();
  const { scrollToMessage } = useMessageScroller();
  const restored = useRef(false);
  // Restore once, when the transcript first has items.
  useEffect(() => {
    if (restored.current || !ready) return;
    restored.current = true;
    if (anchor) scrollToMessage(anchor, { align: "start" });
  }, [ready, anchor, scrollToMessage]);
  useEffect(() => {
    if (!restored.current) return;
    setAnchor(end ? currentAnchorId : null);
  }, [currentAnchorId, end, setAnchor]);
}
