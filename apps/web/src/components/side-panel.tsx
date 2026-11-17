import { type ReactNode, useEffect, useState } from "react";
import { Separator } from "@/components/ui/separator";
import { useSidebar } from "@/components/ui/sidebar";
import { useIsMobile } from "@/hooks/use-mobile";

const clamp = (value: number) =>
  Math.max(320, Math.min(value, window.innerWidth * 0.7));

/**
 * The panel beside the chat: a full page on phones, and from `md` up a panel the owner resizes, its width kept under
 * `widthKey`. `header` fills its top bar; `children` the rest.
 */
export function SidePanel({
  label,
  widthKey,
  header,
  children,
}: {
  label: string;
  widthKey: string;
  header: ReactNode;
  children: ReactNode;
}) {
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
      aria-label={label}
      className="safe-top safe-bottom fixed inset-0 z-40 flex min-h-0 flex-col overscroll-contain border-s bg-background max-md:w-full! max-md:max-w-none! md:relative md:inset-auto md:z-auto md:shrink-0 md:min-w-80 md:pt-0"
      style={{ width: width ?? "45vw", maxWidth: "70vw" }}
    >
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
      <div className="flex min-h-14 shrink-0 items-center gap-2 border-b px-3">
        {header}
      </div>
      <div className="relative min-h-0 flex-1">{children}</div>
    </aside>
  );
}
