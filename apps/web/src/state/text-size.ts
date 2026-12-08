import { createSignal, onCleanup } from "solid-js";

/** The text sizes the owner can pick for this device, as multiples of the system's text size. */
export const textSizes = [
  { value: "small", label: "Small", scale: 0.9 },
  { value: "default", label: "Default", scale: 1 },
  { value: "large", label: "Large", scale: 1.15 },
  { value: "larger", label: "Larger", scale: 1.3 },
  { value: "largest", label: "Largest", scale: 1.5 },
] as const;

export type TextSize = (typeof textSizes)[number]["value"];

const KEY = "alex.text-size";
const SCALES: Record<string, number> = Object.fromEntries(
  textSizes.map((size) => [size.value, size.scale]),
);

/**
 * Sets the root's `--text-scale` from `chosen`, or else the saved size, times the system's text size; returns the
 * size it used. Self-contained: the page's first script runs its source before the first paint.
 */
function applyTextSize(
  key: string,
  scales: Record<string, number>,
  chosen?: string,
): string {
  let saved = chosen;
  if (saved === undefined)
    try {
      saved = localStorage.getItem(key) ?? undefined;
    } catch {
      // Storage can be unavailable in private mode.
    }
  const size =
    saved !== undefined && Object.hasOwn(scales, saved) ? saved : "default";
  const root = document.documentElement;
  let system = 1;
  // iOS keeps 16px for 100%; its Text Size setting reaches only `-apple-system-body`, 17px by default.
  if (
    CSS.supports("-webkit-touch-callout", "none") &&
    CSS.supports("font", "-apple-system-body")
  ) {
    const probe = document.createElement("span");
    probe.style.font = "-apple-system-body";
    root.append(probe);
    system = parseFloat(getComputedStyle(probe).fontSize) / 17 || 1;
    probe.remove();
  }
  root.style.setProperty("--text-scale", String((scales[size] ?? 1) * system));
  return size;
}

/** The page's first script: the saved size before the first paint, so the page never jumps. */
export const textSizeScript = `(${applyTextSize.toString()})(${JSON.stringify(KEY)},${JSON.stringify(SCALES)})`;

/** The root font size in pixels. */
const rootPixels = () =>
  parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

/** This device's text size, kept in `localStorage`: other tabs and the system's text size follow along. */
export function createTextSize() {
  const [size, setSize] = createSignal<TextSize>(
    applyTextSize(KEY, SCALES) as TextSize,
  );
  const [rem, setRem] = createSignal(rootPixels());
  const apply = (chosen?: TextSize) => {
    setSize(applyTextSize(KEY, SCALES, chosen) as TextSize);
    setRem(rootPixels());
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY) apply();
  };
  // iOS changes its Text Size while the app is in the background.
  const onVisible = () => {
    if (document.visibilityState === "visible") apply(size());
  };
  window.addEventListener("storage", onStorage);
  document.addEventListener("visibilitychange", onVisible);
  onCleanup(() => {
    window.removeEventListener("storage", onStorage);
    document.removeEventListener("visibilitychange", onVisible);
  });
  return {
    size,
    /** The root font size in pixels, for widgets that size their rows in pixels. */
    rem,
    set(next: TextSize) {
      try {
        localStorage.setItem(KEY, next);
      } catch {
        // Keep the choice for this page's life.
      }
      apply(next);
    },
  };
}

export type TextSizeState = ReturnType<typeof createTextSize>;
