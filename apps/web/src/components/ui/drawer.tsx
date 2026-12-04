import {
  Drawer as DrawerRoot,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent as DrawerContentPart,
  DrawerHandle as DrawerHandlePart,
  DrawerTitle,
} from "@ui-sdk/solid/drawer";
import { omit, type ComponentProps } from "solid-js";
import { merged } from "./styles";

export { DrawerClose, DrawerTitle };

export function Drawer(props: ComponentProps<typeof DrawerRoot>) {
  return <DrawerRoot {...props} />;
}

/** The sheet: the drawer moves it itself, so only size, surface and corners are set here. */
export function DrawerContent(props: ComponentProps<typeof DrawerContentPart>) {
  const rest = omit(props, "class", "children");
  return (
    <>
      <DrawerBackdrop class="bg-overlay" />
      <DrawerContentPart
        {...rest}
        class={merged(
          "flex flex-col overflow-hidden border border-transparent bg-sidebar text-sidebar-foreground ring-1 ring-floating-ring outline-none data-[side=bottom]:rounded-t-4xl data-[side=bottom]:pb-safe data-[side=left]:pt-safe data-[side=left]:ps-safe data-[side=right]:pt-safe data-[side=right]:pe-safe",
          props.class,
        )}
      >
        {props.children}
      </DrawerContentPart>
    </>
  );
}

export function DrawerHandle(props: ComponentProps<typeof DrawerHandlePart>) {
  const rest = omit(props, "class");
  return (
    <DrawerHandlePart
      {...rest}
      class={merged(
        "mx-auto my-2 flex h-4 w-12 shrink-0 items-center justify-center outline-none before:h-1 before:w-9 before:rounded-full before:bg-input focus-visible:before:bg-ring",
        props.class,
      )}
    />
  );
}
