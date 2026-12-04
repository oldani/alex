import type { JSX } from "@solidjs/web";
import { Dialog, DialogContent } from "@ui-sdk/solid/dialog";

/**
 * The side panel's element, which turns into a modal dialog over the whole page while `full`. It stays where it is
 * (`inline`, kept mounted): moving it would reload an artifact's frame. The dialog traps Tab, joins the layer stack
 * (Escape, nested menus) and pauses the page's shortcuts. Closed, it's a plain landmark.
 */
export function PanelAside(props: {
  full: boolean;
  /** The landmark's name beside the page; in full screen it's the artifact's dialog. */
  label: string;
  onExit: () => void;
  class?: JSX.ClassValue;
  children: JSX.Element;
}) {
  let element: HTMLElement | undefined;
  return (
    <Dialog
      open={props.full}
      onOpenChange={(open) => {
        if (!open) props.onExit();
      }}
    >
      <DialogContent
        keepMounted
        inline
        ref={(el: HTMLElement) => (element = el)}
        // The full-screen toggle stays focused through the switch.
        initialFocus={() =>
          element?.contains(document.activeElement)
            ? (document.activeElement as HTMLElement)
            : element
        }
        render={(part) => (
          <aside
            {...part}
            aria-label={props.full ? "Artifact" : props.label}
            role={props.full ? "dialog" : undefined}
            aria-modal={props.full ? "true" : undefined}
            aria-labelledby={undefined}
            tabindex={props.full ? -1 : undefined}
            hidden={false}
            class={[
              "flex min-h-0 flex-col outline-none",
              props.full &&
                "fixed inset-0 z-50 bg-background text-foreground pt-safe pb-safe",
              props.class,
            ]}
          />
        )}
      >
        {props.children}
      </DialogContent>
    </Dialog>
  );
}
