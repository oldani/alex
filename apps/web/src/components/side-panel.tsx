import { type ReactNode, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { Separator } from "@/components/ui/separator";
import { useSidebar } from "@/components/ui/sidebar";
import { useIsMobile } from "@/hooks/use-mobile";

const clamp = (value: number) =>
  Math.max(320, Math.min(value, window.innerWidth * 0.7));

/**
 * While `active`, everything outside `element` is inert (no focus, no clicks, hidden from assistive technology), as
 * outside a modal dialog, and `element` has focus; after, the element focused before gets it back. The element stays
 * where it is: a dialog primitive would move it into a portal, and a moved iframe reloads its page.
 */
function useModal(element: HTMLElement | null, active: boolean) {
  useEffect(() => {
    if (!active || !element) return;
    const before =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const made: Element[] = [];
    for (let node = element; node.parentElement; node = node.parentElement) {
      if (node === document.body) break;
      for (const sibling of node.parentElement.children)
        if (sibling !== node && !sibling.hasAttribute("inert")) {
          sibling.setAttribute("inert", "");
          made.push(sibling);
        }
    }
    element.focus();
    return () => {
      for (const sibling of made) sibling.removeAttribute("inert");
      before?.focus();
    };
  }, [element, active]);
}

/**
 * The panel beside the chat: a full page on phones, and from `md` up a panel the owner resizes, its width kept under
 * `widthKey`. `header` fills its top bar; `children` the rest. `full` covers the chat and the sidebar as a modal
 * dialog, in the same element, so what it shows stays mounted; Escape there calls `onEscape`.
 */
export function SidePanel({
  label,
  widthKey,
  header,
  children,
  full = false,
  onEscape,
}: {
  label: string;
  widthKey: string;
  header: ReactNode;
  children: ReactNode;
  full?: boolean;
  onEscape?: () => void;
}) {
  const [aside, setAside] = useState<HTMLElement | null>(null);
  useModal(aside, full);
  const mobile = useIsMobile();
  const { setOpen } = useSidebar();
  useEffect(() => {
    // At tablet widths, make room for chat plus the panel instead of squeezing chat behind the sidebar.
    if (!mobile && window.innerWidth < 1024) setOpen(false);
  }, [mobile, setOpen]);
  const [width, setWidth] = useState<number | undefined>(() => {
    try {
      const saved = Number(localStorage.getItem(widthKey));
      return saved > 0 ? clamp(saved) : undefined;
    } catch {
      return undefined;
    }
  });
  const shownWidth =
    width === undefined ? window.innerWidth * 0.45 : clamp(width);
  function resize(value: number) {
    const next = clamp(value);
    setWidth(next);
    try {
      localStorage.setItem(widthKey, String(next));
    } catch {
      /* Session-only sizing. */
    }
  }
  return (
    <aside
      ref={setAside}
      aria-label={label}
      {...(full
        ? {
            role: "dialog",
            "aria-modal": true,
            tabIndex: -1,
            onKeyDown: (event) => {
              if (event.key !== "Escape" || event.defaultPrevented) return;
              // Handled here, so the shortcut that stops the run never sees it.
              event.preventDefault();
              onEscape?.();
            },
          }
        : {})}
      className={cn(
        "safe-top safe-bottom fixed inset-0 flex min-h-0 flex-col overscroll-contain bg-background outline-none",
        full
          ? "z-50 w-full! max-w-none!"
          : "z-40 border-s max-md:w-full! max-md:max-w-none! md:relative md:inset-auto md:z-auto md:shrink-0 md:min-w-80 md:pt-0",
      )}
      style={{ width: width ?? "45vw", maxWidth: "70vw" }}
    >
      {/* A placeholder when full: the children after it keep their place, so nothing remounts. */}
      {!full && (
        <Separator
          orientation="vertical"
          aria-label={`Resize ${label.toLowerCase()} panel`}
          aria-orientation="vertical"
          aria-valuenow={Math.round(shownWidth)}
          aria-valuemin={320}
          aria-valuemax={Math.round(window.innerWidth * 0.7)}
          tabIndex={0}
          className="absolute inset-y-0 -start-1 hidden cursor-col-resize touch-none opacity-0 hover:opacity-100 focus-visible:opacity-100 data-vertical:w-2 md:block"
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              resize(shownWidth + (e.key === "ArrowLeft" ? 24 : -24));
            }
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId))
              resize(window.innerWidth - e.clientX);
          }}
        />
      )}
      <div className="flex min-h-14 shrink-0 items-center gap-2 border-b px-3">
        {header}
      </div>
      <div className="relative min-h-0 flex-1">{children}</div>
    </aside>
  );
}
