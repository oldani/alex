import { useEffect, useState } from "react";
export function useWideDiff() {
  const [wide, setWide] = useState(
    () => matchMedia("(min-width: 1024px)").matches,
  );
  useEffect(() => {
    const media = matchMedia("(min-width: 1024px)");
    const changed = () => setWide(media.matches);
    media.addEventListener("change", changed);
    return () => media.removeEventListener("change", changed);
  }, []);
  return wide;
}
