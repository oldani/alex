import { LucideProvider } from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import { Button as ButtonPart } from "@ui-sdk/solid/button";
import { omit, type ComponentProps } from "solid-js";
import { buttonClass, iconStroke, type ButtonSize } from "./button";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

export type IconButtonProps = Omit<
  ComponentProps<typeof ButtonPart>,
  "children" | "aria-label"
> & {
  /** The accessible name, shown as the tooltip. */
  label: string;
  size?: ButtonSize;
  side?: "top" | "bottom" | "left" | "right";
  children: JSX.Element;
  /** Shown in the tooltip instead of the label, which stays the name, such as why it's disabled. */
  hint?: string | undefined;
  /** Another component's trigger to render instead of a plain Button, like a MenuTrigger. */
  as?: (props: Record<string, unknown>) => JSX.Element;
};

export function IconButton(props: IconButtonProps) {
  const rest = omit(
    props,
    "label",
    "size",
    "side",
    "children",
    "as",
    "class",
    "hint",
  );
  return (
    <Tooltip type={props.hint ? "description" : "label"}>
      <TooltipTrigger
        class={[
          buttonClass({ variant: "icon", size: props.size }),
          props.class as JSX.ClassValue,
        ]}
        aria-label={props.hint ? props.label : undefined}
        render={(trigger) =>
          props.as ? (
            props.as(trigger)
          ) : (
            <ButtonPart focusableWhenDisabled {...trigger} {...rest} />
          )
        }
      >
        <LucideProvider
          size={iconStroke(props.size)}
          strokeWidth={2}
          absoluteStrokeWidth
        >
          {props.children}
        </LucideProvider>
      </TooltipTrigger>
      <TooltipContent side={props.side ?? "bottom"}>
        {props.hint || props.label}
      </TooltipContent>
    </Tooltip>
  );
}
