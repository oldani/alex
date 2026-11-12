import { useEffect, useSyncExternalStore } from "react";
import { useMessageScrollerScrollable } from "@shadcn/react/message-scroller";
import * as commands from "./commands";

const subscribeVisibility = (changed: () => void) => {
  document.addEventListener("visibilitychange", changed);
  return () => document.removeEventListener("visibilitychange", changed);
};
const visible = () => document.visibilityState === "visible";

/**
 * Marks the open conversation read through `newest` while the page shows it: the tab is visible and the transcript
 * is scrolled to its end. Inside the transcript's `MessageScrollerProvider`. A lost call is retried by the next change.
 */
export function useMarkRead(
  id: string | undefined,
  newest: number | undefined,
  readThrough: number | undefined,
) {
  const shown = useSyncExternalStore(subscribeVisibility, visible);
  const { end } = useMessageScrollerScrollable();
  // `end` is whether there is more to scroll to below: none means the newest entry is in view.
  const atEnd = !end;
  useEffect(() => {
    if (!id || !newest || !shown || !atEnd) return;
    if (readThrough !== undefined && readThrough >= newest) return;
    void commands.markRead(id, newest).catch(() => {});
  }, [id, newest, readThrough, shown, atEnd]);
}
