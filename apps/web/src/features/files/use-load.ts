import { useCallback, useEffect, useState } from "react";
import { errorMessage } from "@/lib/api";
/**
 * Loads `load()` again whenever it changes (callers key it with useCallback) and on `retry`. A stale answer is
 * dropped; the last value stays shown while the next one loads.
 */
export function useLoad<T>(load: () => Promise<T>) {
  const [value, setValue] = useState<T>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    void attempt;
    setError("");
    load().then(
      (next) => {
        if (current) setValue(next);
      },
      (e) => {
        if (current) setError(errorMessage(e));
      },
    );
    return () => {
      current = false;
    };
  }, [load, attempt]);
  return {
    value,
    error,
    retry: useCallback(() => setAttempt((n) => n + 1), []),
  };
}
