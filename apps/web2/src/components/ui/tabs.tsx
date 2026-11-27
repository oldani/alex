import {
  Tabs,
  TabsList as TabsListPart,
  TabsPanel,
  TabsTab as TabsTabPart,
} from "@ui-sdk/solid/tabs";
import { omit, type ComponentProps } from "solid-js";
import { merged } from "./styles";

export { Tabs, TabsPanel };

export function TabsList(props: ComponentProps<typeof TabsListPart>) {
  const rest = omit(props, "class");
  return (
    <TabsListPart
      {...rest}
      class={merged("flex items-stretch gap-4", props.class)}
    />
  );
}

/** A tab with the 2px `ring` indicator under it. Switching never animates. */
export function TabsTab(props: ComponentProps<typeof TabsTabPart>) {
  const rest = omit(props, "class");
  return (
    <TabsTabPart
      {...rest}
      class={merged(
        "relative inline-flex h-full cursor-default items-center gap-1.5 text-sm font-medium text-muted-foreground outline-none select-none transition-hover hover:text-foreground focus-visible:text-foreground data-selected:text-foreground data-selected:after:absolute data-selected:after:inset-x-0 data-selected:after:bottom-0 data-selected:after:h-0.5 data-selected:after:bg-ring focus-visible:ring-3 focus-visible:ring-ring/30",
        props.class,
      )}
    />
  );
}

/** Vertical navigation tabs, as in Settings. */
export function NavTab(props: ComponentProps<typeof TabsTabPart>) {
  const rest = omit(props, "class");
  return (
    <TabsTabPart
      {...rest}
      class={merged(
        "flex cursor-default items-center gap-2 rounded-xl px-2.5 py-1.5 text-start text-sm text-subtle-foreground outline-none select-none transition-hover hover:bg-sidebar-accent hover:text-foreground data-selected:bg-selection data-selected:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30 pointer-coarse:min-h-11",
        props.class,
      )}
    />
  );
}
