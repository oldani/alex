import { Textarea as TextareaPart } from "@ui-sdk/solid/textarea";
import { omit, type ComponentProps } from "solid-js";
import { field, merged } from "./styles";

export function Textarea(
  props: ComponentProps<typeof TextareaPart> & { bare?: boolean },
) {
  const rest = omit(props, "class", "bare");
  return (
    <TextareaPart
      {...rest}
      class={merged(
        props.bare
          ? "w-full resize-none bg-transparent text-field text-foreground outline-none placeholder:text-muted-foreground md:text-sm"
          : `${field} resize-none px-2.5 py-1.5`,
        props.class,
      )}
    />
  );
}
