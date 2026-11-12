import { useEffect, useRef, useState } from "react";
import { useMessageScroller } from "@shadcn/react/message-scroller";
import { useSearchTarget } from "@/features/search/use-search-target";

/** How long a search hit stays highlighted. */
const HIGHLIGHT_MS = 2000;
/** Frames a jump is re-applied while the transcript settles (loaded entries resize, auto-scroll reacts). */
const SETTLE_FRAMES = 60;

/**
 * Scrolls to message `key` (centered) and keeps it in view while the transcript settles: the scroller's own reactions to the
 * entries just loaded (prepend preservation, following the end) would otherwise move it away. Stops once it stayed
 * put for a few frames, or when the reader scrolls.
 */
function settle(
  key: string,
  scrollToMessage: (key: string, options: { align: "center" }) => boolean,
) {
  const element = () =>
    document.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(key)}"]`,
    );
  const viewport = element()?.closest<HTMLElement>(
    '[data-slot="message-scroller-viewport"]',
  );
  let frames = 0;
  let still = 0;
  let stopped = false;
  const stop = () => {
    stopped = true;
  };
  for (const name of ["wheel", "touchmove", "keydown"] as const)
    viewport?.addEventListener(name, stop, { once: true, passive: true });
  const tick = () => {
    const target = element();
    if (stopped || !target || !viewport || frames++ > SETTLE_FRAMES) return;
    const box = target.getBoundingClientRect();
    const view = viewport.getBoundingClientRect();
    if (box.top < view.top || box.top > view.bottom - box.height / 2) {
      still = 0;
      scrollToMessage(key, { align: "center" });
    } else if (++still > 5) return;
    requestAnimationFrame(tick);
  };
  scrollToMessage(key, { align: "center" });
  requestAnimationFrame(tick);
}

/**
 * Shows the search hit for conversation `id`, once: loads the entries around it when they aren't held, scrolls to its
 * first rendered item, and highlights it briefly. Inside the transcript's `MessageScrollerProvider`.
 */
export function useScrollToHit(transcript: {
  id: string | undefined;
  items: readonly { key: string; entryId?: number }[];
  ready: boolean;
  loadAround: ((entryId: number) => Promise<void>) | undefined;
}) {
  const { id, items, ready, loadAround } = transcript;
  const [target, setTarget] = useSearchTarget();
  const { scrollToMessage } = useMessageScroller();
  const [highlight, setHighlight] = useState<number>();
  // Re-checks once a load around the hit settled (its items may not change, if it failed).
  const [retry, setRetry] = useState(0);
  // The hit loaded around: `loading` until its entries merged, then `done`.
  const loaded = useRef<{ entryId: number; done: boolean }>(undefined);
  const wanted =
    target && target.conversation === id ? target.entryId : undefined;
  useEffect(() => {
    // `retry` changes once a load settled: check the items again (they may not have changed).
    if (wanted === undefined || !ready || !loadAround || retry < 0) return;
    const item = items.find((each) => each.entryId === wanted);
    if (item) {
      setTarget(null);
      setHighlight(wanted);
      settle(item.key, scrollToMessage);
      return;
    }
    // Not held: load around it once; if it still isn't shown after that, give up.
    if (loaded.current?.entryId === wanted) {
      if (loaded.current.done) setTarget(null);
      return;
    }
    const load = { entryId: wanted, done: false };
    loaded.current = load;
    void loadAround(wanted).finally(() => {
      load.done = true;
      setRetry((value) => value + 1);
    });
  }, [wanted, ready, items, loadAround, scrollToMessage, setTarget, retry]);
  useEffect(() => {
    if (highlight === undefined) return;
    const timer = setTimeout(() => setHighlight(undefined), HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [highlight]);
  return { pending: wanted !== undefined, highlight };
}
