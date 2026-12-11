import type { ConversationId } from "@alex/app/v1";
import { FRAME_CHANNEL } from "@plugins/artifacts/frame";
import { createSignal, onSettled } from "solid-js";
import { frameUrl } from "@/data/artifacts";

const MIN_HEIGHT = 120;

/** A frame's message as the page reads it; anything else posts to the page too, and the frame itself is untrusted. */
export function frameMessage(
  event: Pick<MessageEvent, "source" | "data">,
  frame: Window | null | undefined,
): { type: "size"; height: number } | { type: "escape" } | undefined {
  if (!frame || event.source !== frame) return undefined;
  const data: unknown = event.data;
  if (!data || typeof data !== "object") return undefined;
  const { channel, type, height } = data as Record<string, unknown>;
  if (channel !== FRAME_CHANNEL) return undefined;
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
 * One HTML version in a sandboxed frame. In a card it takes its page's height, up to 70% of the viewport; with `fill`
 * it fills its container. `onEscape`: Esc pressed inside the page, which the app's own keys never see.
 */
export function ArtifactFrame(props: {
  conversation: ConversationId;
  id: string;
  version: number;
  title: string;
  fill?: boolean;
  onEscape?: () => void;
}) {
  let frame: HTMLIFrameElement | undefined;
  const [height, setHeight] = createSignal(MIN_HEIGHT);
  onSettled(() => {
    const received = (event: MessageEvent) => {
      const message = frameMessage(event, frame?.contentWindow);
      if (message?.type === "size")
        setHeight(
          Math.min(
            Math.max(MIN_HEIGHT, message.height),
            Math.round(window.innerHeight * 0.7),
          ),
        );
      else if (message?.type === "escape") props.onEscape?.();
    };
    addEventListener("message", received);
    return () => removeEventListener("message", received);
  });
  return (
    <iframe
      ref={(element) => (frame = element)}
      title={props.title}
      sandbox="allow-scripts allow-forms allow-modals allow-pointer-lock"
      src={frameUrl(props.conversation, props.id, props.version)}
      class={["block w-full border-0 bg-white", props.fill && "h-full"]}
      style={props.fill ? undefined : { height: `${height()}px` }}
    />
  );
}
