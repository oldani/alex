import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar as ScrollAreaScrollbarPart,
  ScrollAreaScrollToEnd as ScrollAreaScrollToEndPart,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/solid/scroll-area";
import { omit, type ComponentProps } from "solid-js";
import { buttonClass } from "./button";
import { floating, merged } from "./styles";

export { createScrollAreaController } from "@ui-sdk/solid/scroll-area";
export { ScrollArea, ScrollAreaContent, ScrollAreaViewport };

/** A thin vertical scrollbar that shows while the area scrolls or the pointer is over it. */
export function ScrollAreaScrollbar(
  props: ComponentProps<typeof ScrollAreaScrollbarPart>,
) {
  const rest = omit(props, "class");
  return (
    <ScrollAreaScrollbarPart
      {...rest}
      class={merged(
        "absolute inset-y-0 end-0 flex w-2.5 touch-none p-0.5 opacity-0 transition-opacity duration-150 ease select-none data-visible:opacity-100",
        props.class,
      )}
    >
      <ScrollAreaThumb class="flex-1 rounded-full bg-faint" />
    </ScrollAreaScrollbarPart>
  );
}

/** Brings a sticky area back to its end; it shows only while the view is away from it. */
export function ScrollAreaScrollToEnd(
  props: ComponentProps<typeof ScrollAreaScrollToEndPart>,
) {
  const rest = omit(props, "class");
  return (
    <ScrollAreaScrollToEndPart
      {...rest}
      class={merged(
        `${buttonClass({ variant: "secondary", size: "sm", iconSide: "end" })} ${floating} pointer-events-none opacity-0 transition-[opacity,scale] duration-200 ease-out motion-safe:scale-95 data-visible:pointer-events-auto data-visible:opacity-100 motion-safe:data-visible:scale-100`,
        props.class,
      )}
    />
  );
}
