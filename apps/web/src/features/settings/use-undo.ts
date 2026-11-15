import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "@/lib/api";

const UNDO_MS = 5000;
type Pending = {
  id: number;
  text: string;
  keys: string[];
  commit: () => unknown;
};
let seq = 0;

/**
 * One-tap removals with an undo window. `defer` hides its keys at once and runs `commit` after
 * five seconds, when another removal starts, or when the owner of the hook unmounts. Keys stay
 * hidden until an async commit settles, so a removed row never flashes back; a failed commit
 * shows its row again and reports the error.
 */
export function useUndo() {
  const [pending, setPending] = useState<Pending | null>(null);
  const [settling, setSettling] = useState<string[]>([]);
  const [error, setError] = useState("");
  const current = useRef<Pending | null>(null);
  const mounted = useRef(true);

  const run = useCallback((item: Pending) => {
    let result: unknown;
    try {
      result = item.commit();
    } catch (reason) {
      setError(errorMessage(reason));
      return;
    }
    if (!(result instanceof Promise)) return;
    setSettling((keys) => [...keys, ...item.keys]);
    result
      .catch((reason: unknown) => {
        if (mounted.current) setError(errorMessage(reason));
      })
      .finally(() => {
        if (mounted.current)
          setSettling((keys) => keys.filter((k) => !item.keys.includes(k)));
      });
  }, []);

  const flush = useCallback(() => {
    const item = current.current;
    current.current = null;
    setPending(null);
    if (item) run(item);
  }, [run]);

  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(flush, UNDO_MS);
    return () => clearTimeout(timer);
  }, [pending, flush]);

  // Closing settings commits what is waiting instead of dropping it.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const item = current.current;
      current.current = null;
      if (item) run(item);
    };
  }, [run]);

  return {
    /** The removal that can still be undone, for the toast. */
    pending,
    /** The last commit that failed. */
    error,
    dismissError: () => setError(""),
    hidden: (key: string) =>
      Boolean(pending?.keys.includes(key)) || settling.includes(key),
    defer(text: string, keys: string[], commit: () => unknown) {
      const previous = current.current;
      if (previous) run(previous);
      setError("");
      const item = { id: ++seq, text, keys, commit };
      current.current = item;
      setPending(item);
    },
    undo() {
      current.current = null;
      setPending(null);
    },
  };
}
