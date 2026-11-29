import {
  Popover as PopoverRoot,
  PopoverClose,
  PopoverContent as PopoverContentPart,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/solid/popover";
import { omit, useContext, type ComponentProps } from "solid-js";
import { createInstant, InstantContext } from "./popup";
import { floating, merged, popupMotion } from "./styles";

export {
  createPopoverController,
  type PopoverController,
} from "@ui-sdk/solid/popover";
export { PopoverClose, PopoverDescription, PopoverTitle, PopoverTrigger };

/** On phones a popover is a bottom sheet (`presentation="auto"`). */
export function Popover(props: ComponentProps<typeof PopoverRoot>) {
  const motion = createInstant();
  const rest = omit(props, "onOpenChange");
  return (
    <InstantContext value={motion.instant}>
      <PopoverRoot
        presentation="auto"
        {...rest}
        onOpenChange={motion.track(props.onOpenChange)}
      />
    </InstantContext>
  );
}

export function PopoverContent(
  props: ComponentProps<typeof PopoverContentPart>,
) {
  const instant = useContext(InstantContext);
  const rest = omit(props, "class");
  return (
    <PopoverContentPart
      sideOffset={6}
      {...rest}
      data-instant={instant() ? "" : undefined}
      class={merged(
        `${floating} ${popupMotion} w-72 rounded-3xl outline-none data-[presentation=sheet]:w-full data-[presentation=sheet]:max-w-none data-[presentation=sheet]:rounded-b-none data-[presentation=sheet]:pb-safe`,
        props.class,
      )}
    />
  );
}
