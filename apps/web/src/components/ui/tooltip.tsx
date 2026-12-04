import {
  Tooltip as TooltipRoot,
  TooltipContent as TooltipContentPart,
  TooltipShortcut,
  TooltipTrigger,
} from "@ui-sdk/solid/tooltip";
import { omit, type ComponentProps } from "solid-js";
import { merged } from "./styles";

export { TooltipTrigger, TooltipShortcut };

export function Tooltip(props: ComponentProps<typeof TooltipRoot>) {
  return <TooltipRoot delay={500} {...props} />;
}

const content = [
  "z-50 max-w-xs rounded-xl border border-transparent bg-foreground px-3 py-1.5 text-xs text-background",
  "origin-(--transform-origin) transition-[opacity,scale] duration-125 ease-out",
  "data-starting-style:opacity-0 data-ending-style:opacity-0",
  "motion-safe:data-starting-style:scale-97 motion-safe:data-ending-style:scale-97",
  "data-instant:transition-none",
].join(" ");

export function TooltipContent(
  props: ComponentProps<typeof TooltipContentPart>,
) {
  const rest = omit(props, "class");
  return (
    <TooltipContentPart
      sideOffset={6}
      {...rest}
      class={merged(content, props.class)}
    />
  );
}
