import { createEffect } from "solid-js";

/**
 * While `active`, everything outside the element is inert (no focus, no clicks, hidden from assistive technology), as
 * outside a modal dialog, and focus is inside it; after, the element focused before gets it back. The element stays
 * where it is: a dialog primitive would move it into a portal, and a moved iframe reloads its page.
 */
export function createModal(
  element: () => HTMLElement | undefined,
  active: () => boolean,
) {
  createEffect(
    () => (active() ? element() : undefined),
    (shown) => {
      if (!shown) return;
      const before =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      const made: Element[] = [];
      for (let node = shown; node.parentElement; node = node.parentElement) {
        if (node === document.body) break;
        for (const sibling of node.parentElement.children)
          if (sibling !== node && !sibling.hasAttribute("inert")) {
            sibling.setAttribute("inert", "");
            made.push(sibling);
          }
      }
      if (!shown.contains(document.activeElement)) shown.focus();
      return () => {
        for (const sibling of made) sibling.removeAttribute("inert");
        if (before?.isConnected && !before.closest("[inert]")) before.focus();
      };
    },
  );
}
