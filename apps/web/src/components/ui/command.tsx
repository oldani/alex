import {
  Command,
  CommandEmpty as CommandEmptyPart,
  CommandGroup,
  CommandGroupLabel as CommandGroupLabelPart,
  CommandInput as CommandInputPart,
  CommandItem as CommandItemPart,
  CommandList as CommandListPart,
  CommandSeparator,
  CommandStatus,
} from "@ui-sdk/solid/command";
import { omit, type ComponentProps } from "solid-js";
import { groupLabel, menuItem, merged } from "./styles";

export { createCommandController } from "@ui-sdk/solid/command";
export { Command, CommandGroup, CommandSeparator, CommandStatus };

export function CommandInput(props: ComponentProps<typeof CommandInputPart>) {
  const rest = omit(props, "class");
  return (
    <CommandInputPart
      {...rest}
      class={merged(
        "h-10 w-full bg-transparent px-3 text-field text-foreground outline-none placeholder:text-muted-foreground md:text-sm",
        props.class,
      )}
    />
  );
}

export function CommandList(props: ComponentProps<typeof CommandListPart>) {
  const rest = omit(props, "class");
  return (
    <CommandListPart
      {...rest}
      class={merged("overflow-auto overscroll-contain p-1", props.class)}
    />
  );
}

export function CommandItem(props: ComponentProps<typeof CommandItemPart>) {
  const rest = omit(props, "class");
  return <CommandItemPart {...rest} class={merged(menuItem, props.class)} />;
}

export function CommandGroupLabel(
  props: ComponentProps<typeof CommandGroupLabelPart>,
) {
  const rest = omit(props, "class");
  return (
    <CommandGroupLabelPart {...rest} class={merged(groupLabel, props.class)} />
  );
}

export function CommandEmpty(props: ComponentProps<typeof CommandEmptyPart>) {
  const rest = omit(props, "class");
  return (
    <CommandEmptyPart
      {...rest}
      class={merged(
        "px-3 py-6 text-center text-sm text-muted-foreground not-data-empty:hidden",
        props.class,
      )}
    />
  );
}
