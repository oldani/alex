import {
  Menu as MenuRoot,
  MenuContent as MenuContentPart,
  MenuGroup,
  MenuGroupLabel as MenuGroupLabelPart,
  MenuItem as MenuItemPart,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem as MenuRadioItemPart,
  MenuSeparator as MenuSeparatorPart,
  MenuTrigger,
} from "@ui-sdk/solid/menu";
import { omit, useContext, type ComponentProps } from "solid-js";
import { createInstant, InstantContext } from "./popup";
import { floating, groupLabel, menuItem, merged, popupMotion } from "./styles";

export { createMenuController, type MenuController } from "@ui-sdk/solid/menu";
export { MenuGroup, MenuItemIndicator, MenuRadioGroup, MenuTrigger };

export function Menu(props: ComponentProps<typeof MenuRoot>) {
  const motion = createInstant();
  const rest = omit(props, "onOpenChange");
  return (
    <InstantContext value={motion.instant}>
      <MenuRoot
        presentation="auto"
        {...rest}
        onOpenChange={motion.track(props.onOpenChange)}
      />
    </InstantContext>
  );
}

export function MenuContent(props: ComponentProps<typeof MenuContentPart>) {
  const instant = useContext(InstantContext);
  const rest = omit(props, "class");
  return (
    <MenuContentPart
      sideOffset={6}
      {...rest}
      data-instant={instant() ? "" : undefined}
      class={merged(
        `${floating} ${popupMotion} max-h-(--available-height) min-w-44 overflow-auto overscroll-contain rounded-3xl p-1 outline-none data-[presentation=sheet]:max-h-[85dvh] data-[presentation=sheet]:rounded-b-none data-[presentation=sheet]:pb-safe-1`,
        props.class,
      )}
    />
  );
}

export function MenuItem(props: ComponentProps<typeof MenuItemPart>) {
  const rest = omit(props, "class");
  return <MenuItemPart {...rest} class={merged(menuItem, props.class)} />;
}

export function MenuRadioItem(props: ComponentProps<typeof MenuRadioItemPart>) {
  const rest = omit(props, "class");
  return <MenuRadioItemPart {...rest} class={merged(menuItem, props.class)} />;
}

export function MenuGroupLabel(
  props: ComponentProps<typeof MenuGroupLabelPart>,
) {
  const rest = omit(props, "class");
  return (
    <MenuGroupLabelPart {...rest} class={merged(groupLabel, props.class)} />
  );
}

export function MenuSeparator(props: ComponentProps<typeof MenuSeparatorPart>) {
  const rest = omit(props, "class");
  return (
    <MenuSeparatorPart
      {...rest}
      class={merged("-mx-1 my-1 h-px bg-border", props.class)}
    />
  );
}
