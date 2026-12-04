import {
  SegmentedControl as SegmentedControlPart,
  SegmentedControlItem as SegmentedControlItemPart,
} from "@ui-sdk/solid/segmented-control";
import { omit, type ComponentProps } from "solid-js";
import { merged } from "./styles";

export function SegmentedControl(
  props: ComponentProps<typeof SegmentedControlPart>,
) {
  const rest = omit(props, "class");
  return (
    <SegmentedControlPart
      {...rest}
      class={merged(
        "inline-flex shrink-0 items-center gap-0.5 rounded-2xl bg-background p-0.5",
        props.class,
      )}
    />
  );
}

export function SegmentedControlItem(
  props: ComponentProps<typeof SegmentedControlItemPart>,
) {
  const rest = omit(props, "class");
  return (
    <SegmentedControlItemPart
      {...rest}
      class={merged(
        "h-7 cursor-default rounded-xl px-2.5 text-xs font-medium whitespace-nowrap text-muted-foreground outline-none select-none transition-hover hover:text-foreground data-checked:bg-secondary data-checked:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30 pointer-coarse:min-h-11",
        props.class,
      )}
    />
  );
}
