import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** The frame route's `channel`; see `apps/backend/plugins/artifacts/frame.ts`. */
const CHANNEL = "alex-artifact";
const MIN_HEIGHT = 120;

/** The frame route for one version: also what **Open in new tab** opens. */
export const frameUrl = (conversation: string, id: string, version: number) =>
  `/artifact-frame?${new URLSearchParams({ conversation, id, version: String(version) })}`;

/** What a frame reports: its content height, or an Escape the page didn't handle itself. */
export type FrameMessage =
  | { type: "size"; height: number }
  | { type: "escape" };
/**
 * `event` as a message of the frame whose window is `frame`, else `undefined`. Anything else may post to the page,
 * and the frame's own messages are untrusted: only their shape is used.
 */
export function frameMessage(
  event: Pick<MessageEvent, "source" | "data">,
  frame: Window | null | undefined,
): FrameMessage | undefined {
  if (!frame || event.source !== frame) return undefined;
  const data: unknown = event.data;
  if (!data || typeof data !== "object") return undefined;
  const { channel, type, height } = data as Record<string, unknown>;
  if (channel !== CHANNEL) return undefined;
  if (type === "escape") return { type };
  if (
    type === "size" &&
    typeof height === "number" &&
    Number.isFinite(height) &&
    height >= 0
  )
    return { type, height };
  return undefined;
}

/**
 * One HTML version in a sandboxed frame. The `sandbox` attribute and the route's CSP each isolate the page. In a card
 * (`fill` false) the frame follows the page's height from 120 px up to 70% of the viewport, then scrolls inside;
 * otherwise it fills its container. `onEscape`: the owner pressed Escape inside the page, which the app's own key
 * handlers never see.
 */
export function ArtifactFrame({
  conversation,
  id,
  version,
  title,
  fill = false,
  onEscape,
}: {
  conversation: string;
  id: string;
  version: number;
  title: string;
  fill?: boolean;
  onEscape?: () => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState<number>();
  useEffect(() => {
    function received(event: MessageEvent) {
      const message = frameMessage(event, frame.current?.contentWindow);
      if (message?.type === "size") setHeight(message.height);
      else if (message?.type === "escape") onEscape?.();
    }
    addEventListener("message", received);
    return () => removeEventListener("message", received);
  }, [onEscape]);
  return (
    <iframe
      ref={frame}
      title={title}
      sandbox="allow-scripts allow-forms allow-modals allow-pointer-lock"
      src={frameUrl(conversation, id, version)}
      className={cn(
        "block w-full border-0 bg-white",
        fill ? "h-full" : "max-h-[70vh] min-h-30",
      )}
      style={
        fill
          ? undefined
          : { height: Math.max(MIN_HEIGHT, height ?? MIN_HEIGHT) }
      }
    />
  );
}
