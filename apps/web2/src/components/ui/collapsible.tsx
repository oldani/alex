import {
  Collapsible,
  CollapsiblePanel as CollapsiblePanelPart,
  CollapsibleTrigger,
} from "@ui-sdk/solid/collapsible";
import { omit, type ComponentProps } from "solid-js";
import { merged } from "./styles";

export { Collapsible, CollapsibleTrigger };

/** Opens as a whole: `height` and `opacity`, 200ms. */
export function CollapsiblePanel(
  props: ComponentProps<typeof CollapsiblePanelPart>,
) {
  const rest = omit(props, "class");
  return (
    <CollapsiblePanelPart
      {...rest}
      class={merged(
        "h-(--collapsible-panel-height) overflow-hidden transition-[height,opacity] duration-200 ease-out data-starting-style:h-0 data-starting-style:opacity-0 data-ending-style:h-0 data-ending-style:opacity-0",
        props.class,
      )}
    />
  );
}
