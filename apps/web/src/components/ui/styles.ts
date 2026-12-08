import type { JSX } from "@solidjs/web";

type ClassProp<S> = JSX.ClassValue | ((state: S) => JSX.ClassValue);

/** Reef's classes first, then the caller's, which may be a function of the part's state. */
export function merged<S>(base: JSX.ClassValue, cls: ClassProp<S> | undefined) {
  return (state: S): JSX.ClassValue => [
    base,
    typeof cls === "function" ? cls(state) : cls,
  ];
}

export const floating =
  "border border-transparent bg-popover text-start text-popover-foreground ring-1 ring-floating-ring";

export const focusRing =
  "outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30";

export const field = [
  "w-full rounded-2xl border border-input bg-card text-field text-foreground md:text-sm",
  "placeholder:text-muted-foreground",
  "outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30",
  "data-disabled:opacity-50",
].join(" ");

export const menuItem = [
  "flex min-h-7 cursor-default items-center gap-2 rounded-xl px-2 py-1.5 text-sm outline-none select-none",
  "transition-hover data-highlighted:bg-accent data-highlighted:text-accent-foreground",
  "data-disabled:opacity-50 pointer-coarse:min-h-11",
].join(" ");

export const groupLabel =
  "px-2 py-1.5 text-xs font-medium text-muted-foreground";

export const popupMotion = [
  "origin-(--transform-origin) transition-[opacity,scale] duration-200 ease-out",
  "data-starting-style:opacity-0 data-ending-style:opacity-0",
  "motion-safe:data-starting-style:scale-95 motion-safe:data-ending-style:scale-95",
  "data-instant:transition-none",
].join(" ");
