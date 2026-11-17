import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** The frame route's `channel`; see `apps/backend/plugins/artifacts/frame.ts`. */
const CHANNEL = "alex-artifact";
const MIN_HEIGHT = 120;

/** The frame route for one version: also what **Open in new tab** opens. */
export const frameUrl = (conversation: string, id: string, version: number) =>
  `/artifact-frame?${new URLSearchParams({ conversation, id, version: String(version) })}`;

/** What a frame reports. Only its content height is used for now. */
export type FrameMessage = { level: string; message: string; height?: number };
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
  const { channel, level, message, height } = data as Record<string, unknown>;
  if (channel !== CHANNEL || typeof level !== "string") return undefined;
  return {
    level,
    message: typeof message === "string" ? message : "",
    ...(typeof height === "number" && Number.isFinite(height) && height >= 0
      ? { height }
      : {}),
  };
}

/**
 * One HTML version in a sandboxed frame. The `sandbox` attribute and the route's CSP each isolate the page. In a card
 * (`fill` false) the frame follows the page's height from 120 px up to 70% of the viewport, then scrolls inside;
 * otherwise it fills its container.
 */
export function ArtifactFrame({
  conversation,
  id,
  version,
  title,
  fill = false,
  initialHeight,
  onHeight,
}: {
  conversation: string;
  id: string;
  version: number;
  title: string;
  fill?: boolean;
  initialHeight?: number | undefined;
  onHeight?: (height: number) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(initialHeight);
  useEffect(() => {
    function received(event: MessageEvent) {
      const message = frameMessage(event, frame.current?.contentWindow);
      if (message?.height === undefined) return;
      setHeight(message.height);
      onHeight?.(message.height);
    }
    addEventListener("message", received);
    return () => removeEventListener("message", received);
  }, [onHeight]);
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
