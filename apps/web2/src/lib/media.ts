import { createSignal, onSettled } from "solid-js";

export const PHONE_QUERY = "(max-width: 47.999rem)";

/** Whether `query` matches, following changes once mounted. */
export function createMediaQuery(query: string, onChange?: () => void) {
  const [matches, setMatches] = createSignal(false);
  onSettled(() => {
    const list = window.matchMedia(query);
    setMatches(list.matches);
    const changed = () => {
      setMatches(list.matches);
      onChange?.();
    };
    list.addEventListener("change", changed);
    return () => list.removeEventListener("change", changed);
  });
  return matches;
}
