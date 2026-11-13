import { useEffect, useState } from "react";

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
    const observer = new MutationObserver(() =>
      setDark(document.documentElement.classList.contains("dark")),
    );
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => observer.disconnect();
  }, []);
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
