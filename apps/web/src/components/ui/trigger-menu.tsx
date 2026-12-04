import {
  TriggerMenu,
  TriggerMenuContent as TriggerMenuContentPart,
  TriggerMenuEmpty as TriggerMenuEmptyPart,
  TriggerMenuGroup,
  TriggerMenuGroupLabel as TriggerMenuGroupLabelPart,
  TriggerMenuItem as TriggerMenuItemPart,
  TriggerMenuList,
  TriggerMenuStatus,
} from "@ui-sdk/solid/trigger-menu";
import { omit, type ComponentProps } from "solid-js";
import { floating, groupLabel, menuItem, merged, popupMotion } from "./styles";

export {
  createTriggerMenuController,
  textFieldAdapter,
  type TextEditorAdapter,
  type TriggerDefinition,
} from "@ui-sdk/solid/trigger-menu";
export { TriggerMenu, TriggerMenuGroup, TriggerMenuList, TriggerMenuStatus };

/** The floating suggestion surface and its motion. */
export function TriggerMenuContent(
  props: ComponentProps<typeof TriggerMenuContentPart>,
) {
  const rest = omit(props, "class");
  return (
    <TriggerMenuContentPart
      sideOffset={6}
      {...rest}
      class={merged(
        `${floating} ${popupMotion} z-50 max-h-[min(18rem,var(--available-height))] overflow-auto overscroll-contain rounded-3xl p-1 outline-none`,
        props.class,
      )}
    />
  );
}

export function TriggerMenuItem(
  props: ComponentProps<typeof TriggerMenuItemPart>,
) {
  const rest = omit(props, "class");
  return (
    <TriggerMenuItemPart {...rest} class={merged(menuItem, props.class)} />
  );
}

export function TriggerMenuGroupLabel(
  props: ComponentProps<typeof TriggerMenuGroupLabelPart>,
) {
  const rest = omit(props, "class");
  return (
    <TriggerMenuGroupLabelPart
      {...rest}
      class={merged(groupLabel, props.class)}
    />
  );
}

export function TriggerMenuEmpty(
  props: ComponentProps<typeof TriggerMenuEmptyPart>,
) {
  const rest = omit(props, "class");
  return (
    <TriggerMenuEmptyPart
      {...rest}
      class={merged(
        "px-2 py-3 text-center text-xs text-muted-foreground",
        props.class,
      )}
    />
  );
}
