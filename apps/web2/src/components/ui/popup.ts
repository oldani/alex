import { createContext, createSignal, useContext } from "solid-js";

type Details = { source?: string };

/**
 * A popup opened or closed from the keyboard doesn't animate (DESIGN.md): the wrapper keeps the last change's source,
 * and its content reads it as `data-instant`.
 */
export function createInstant() {
  const [instant, setInstant] = createSignal(false);
  return {
    instant,
    track<D extends Details>(
      handler: ((open: boolean, details: D) => void) | undefined,
    ) {
      return (open: boolean, details: D) => {
        setInstant(details.source === "keyboard");
        handler?.(open, details);
      };
    },
  };
}

export const InstantContext = createContext<() => boolean>(() => false);

export const useInstant = () => {
  const instant = useContext(InstantContext);
  return () => (instant() ? "" : undefined);
};
