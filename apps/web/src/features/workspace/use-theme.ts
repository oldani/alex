import { useEffect, useState } from "react";
import { toast } from "sonner";

export function useTheme() {
  const [dark, setDark] = useState(() =>
    document.documentElement.classList.contains("dark"),
  );
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    function followSystem() {
      let saved = null;
      try {
        saved = localStorage.getItem("alex-theme");
      } catch {
        /* Storage can be unavailable in private mode. */
      }
      if (!saved) setDark(media.matches);
    }
    media.addEventListener("change", followSystem);
    return () => media.removeEventListener("change", followSystem);
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", dark ? "#171b1d" : "#ffffff");
  }, [dark]);
  function toggle() {
    const next = !dark;
    try {
      localStorage.setItem("alex-theme", next ? "dark" : "light");
    } catch {
      /* Keep the choice for this session. */
    }
    setDark(next);
    toast.success(next ? "Dark theme" : "Light theme");
  }
  return { dark, toggle };
}
