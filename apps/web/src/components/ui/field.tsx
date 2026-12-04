import {
  Field,
  FieldDescription as FieldDescriptionPart,
  FieldError as FieldErrorPart,
  FieldLabel as FieldLabelPart,
} from "@ui-sdk/solid/field";
import { omit, type ComponentProps } from "solid-js";
import { merged } from "./styles";

export { Field };

export function FieldLabel(props: ComponentProps<typeof FieldLabelPart>) {
  const rest = omit(props, "class");
  return (
    <FieldLabelPart
      {...rest}
      class={merged("text-sm font-medium text-foreground", props.class)}
    />
  );
}

export function FieldDescription(
  props: ComponentProps<typeof FieldDescriptionPart>,
) {
  const rest = omit(props, "class");
  return (
    <FieldDescriptionPart
      {...rest}
      class={merged("text-xs text-muted-foreground", props.class)}
    />
  );
}

export function FieldError(props: ComponentProps<typeof FieldErrorPart>) {
  const rest = omit(props, "class");
  return (
    <FieldErrorPart
      {...rest}
      class={merged("text-xs text-destructive", props.class)}
    />
  );
}
