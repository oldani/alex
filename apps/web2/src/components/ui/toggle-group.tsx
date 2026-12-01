import { LucideProvider } from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import {
  Toggle as TogglePart,
  ToggleGroup as ToggleGroupPart,
} from "@ui-sdk/solid/toggle";
import { omit, type ComponentProps } from "solid-js";
import { buttonClass, iconStroke } from "./button";
import { merged } from "./styles";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

export function ToggleGroup(props: ComponentProps<typeof ToggleGroupPart>) {
  const rest = omit(props, "class");
  return (
    <ToggleGroupPart
      {...rest}
      class={merged("flex items-center gap-1", props.class)}
    />
  );
}

/** An icon-only toggle in a group: the label is its name and its tooltip. */
export function ToggleIconButton(props: {
  value: string;
  label: string;
  id?: string;
  children: JSX.Element;
}) {
  return (
    <Tooltip type="label">
      <TooltipTrigger
        class={[
          buttonClass({ variant: "icon" }),
          "aria-pressed:bg-accent aria-pressed:text-foreground",
        ]}
        render={(trigger) => (
          <TogglePart {...trigger} id={props.id} value={props.value} />
        )}
      >
        <LucideProvider
          size={iconStroke(undefined)}
          strokeWidth={2}
          absoluteStrokeWidth
        >
          {props.children}
        </LucideProvider>
      </TooltipTrigger>
      <TooltipContent side="bottom">{props.label}</TooltipContent>
    </Tooltip>
  );
}
