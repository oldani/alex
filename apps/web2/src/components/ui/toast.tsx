import { Check } from "@lucide/solid";
import {
  Toast,
  ToastRegion as ToastRegionPart,
  ToastTitle,
  createToaster,
  type Toaster,
} from "@ui-sdk/solid/toast";

export { createToaster, type Toaster };

/** Top center, at most three, about three seconds each; polite and never focused. */
export function ToastRegion(props: { toaster: Toaster }) {
  return (
    <ToastRegionPart
      toaster={props.toaster}
      side="top"
      align="center"
      maxVisible={3}
      expanded
      shortcut={null}
      class="pointer-events-none fixed inset-x-3 top-16 z-50 m-0 flex flex-col items-center gap-2 border-0 bg-transparent p-0 pt-safe md:top-3"
    >
      {() => (
        <Toast class="pointer-events-auto flex max-w-full items-center gap-2 rounded-3xl border border-transparent bg-popover px-3.5 py-2.5 text-xs text-popover-foreground ring-1 ring-floating-ring transition-[opacity,translate] duration-400 ease select-none data-starting-style:opacity-0 data-ending-style:opacity-0 motion-safe:data-starting-style:-translate-y-full motion-safe:data-ending-style:-translate-y-full">
          <Check
            size={16}
            strokeWidth={1.5}
            absoluteStrokeWidth
            class="shrink-0 text-link"
          />
          <ToastTitle class="min-w-0" />
        </Toast>
      )}
    </ToastRegionPart>
  );
}
