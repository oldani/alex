import {
  Listbox,
  ListboxGroup,
  ListboxGroupLabel as ListboxGroupLabelPart,
  ListboxItem as ListboxItemPart,
} from "@ui-sdk/solid/listbox";
import { omit, type ComponentProps } from "solid-js";
import { groupLabel, menuItem, merged } from "./styles";

export { Listbox, ListboxGroup };

export function ListboxItem(props: ComponentProps<typeof ListboxItemPart>) {
  const rest = omit(props, "class");
  return <ListboxItemPart {...rest} class={merged(menuItem, props.class)} />;
}

export function ListboxGroupLabel(
  props: ComponentProps<typeof ListboxGroupLabelPart>,
) {
  const rest = omit(props, "class");
  return (
    <ListboxGroupLabelPart {...rest} class={merged(groupLabel, props.class)} />
  );
}
