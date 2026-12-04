import { Input as InputPart } from "@ui-sdk/solid/input";
import { omit, type ComponentProps } from "solid-js";
import { field, merged } from "./styles";

export function Input(props: ComponentProps<typeof InputPart>) {
  const rest = omit(props, "class");
  return (
    <InputPart {...rest} class={merged(`${field} h-8 px-2.5`, props.class)} />
  );
}
