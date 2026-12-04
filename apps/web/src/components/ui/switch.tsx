import { Switch as SwitchPart, SwitchThumb } from "@ui-sdk/solid/switch";
import { omit, type ComponentProps } from "solid-js";
import { merged } from "./styles";

export function Switch(
  props: Omit<ComponentProps<typeof SwitchPart>, "children">,
) {
  const rest = omit(props, "class");
  return (
    <SwitchPart
      {...rest}
      class={merged(
        "inline-flex h-5 w-9 shrink-0 cursor-default items-center rounded-2xl bg-input p-0.5 outline-none transition-hover data-checked:bg-primary data-disabled:opacity-50 focus-visible:ring-3 focus-visible:ring-ring/30",
        props.class,
      )}
    >
      <SwitchThumb class="size-4 rounded-xl bg-foreground transition-[translate] duration-200 ease-out data-checked:translate-x-4 rtl:data-checked:-translate-x-4 data-checked:bg-primary-foreground" />
    </SwitchPart>
  );
}
