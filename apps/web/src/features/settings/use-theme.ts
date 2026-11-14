import { useEffect, useState, useSyncExternalStore } from "react";

// index.html owns the storage key and colors so its pre-paint script agrees.
const meta = document.querySelector<HTMLMetaElement>(
  'meta[name="theme-color"]',
);
const storageKey = meta?.dataset.storageKey ?? "alex-theme";

function savedTheme() {
  try {
    return localStorage.getItem(storageKey);
  } catch {
    return null; // Storage can be unavailable in private mode.
  }
}

export function useTheme() {
  const [dark, setDark] = useState(() =>
    document.documentElement.classList.contains("dark"),
  );
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    function followSystem() {
      if (!savedTheme()) setDark(media.matches);
    }
    media.addEventListener("change", followSystem);
    return () => media.removeEventListener("change", followSystem);
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
    const color = dark ? meta?.dataset.dark : meta?.dataset.light;
    if (meta && color) meta.content = color;
  }, [dark]);
  function toggle() {
    const next = !dark;
    try {
      localStorage.setItem(storageKey, next ? "dark" : "light");
    } catch {
      /* Keep the choice for this session. */
    }
    setDark(next);
  }
  return { dark, toggle };
}

const darkListeners = new Set<() => void>();
let darkObserver: MutationObserver | undefined;
function subscribeDark(listener: () => void) {
  darkListeners.add(listener);
  darkObserver ??= new MutationObserver(() => {
    for (const fn of darkListeners) fn();
  });
  if (darkListeners.size === 1)
    darkObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
  return () => {
    darkListeners.delete(listener);
    if (!darkListeners.size) darkObserver?.disconnect();
  };
}
const isDark = () => document.documentElement.classList.contains("dark");
/** Whether the page shows dark, following `useTheme`'s owner through one shared observer. */
export function useIsDark() {
  return useSyncExternalStore(subscribeDark, isDark);
}
