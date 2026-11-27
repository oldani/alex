import {
  Resizable,
  ResizableHandle as ResizableHandlePart,
  ResizablePanel,
} from "@ui-sdk/solid/resizable";
import { omit, type ComponentProps } from "solid-js";
import { merged } from "./styles";

export { Resizable, ResizablePanel };

/** A 1px line with a wider hit area; resizing never animates. */
export function ResizableHandle(
  props: ComponentProps<typeof ResizableHandlePart>,
) {
  const rest = omit(props, "class");
  return (
    <ResizableHandlePart
      {...rest}
      class={merged(
        "relative w-px shrink-0 bg-border outline-none after:absolute after:inset-y-0 after:-left-1 after:w-2 after:cursor-col-resize hover:bg-ring data-dragging:bg-ring focus-visible:bg-ring",
        props.class,
      )}
    />
  );
}
