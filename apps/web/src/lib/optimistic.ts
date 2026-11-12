// Adapted from pi/apps/p2/src/runtime/web.tsx (MIT).
import { useCallback, useOptimistic, useTransition } from "react";

/**
 * React's `useOptimistic` plus a transition: `[shown, run, pending]`. `run(guess, call)` shows `apply(value, guess)`
 * at once and keeps it until `call()` settles. A call's answer follows its state (Chord), so on success the real value
 * has replaced the guess in the same frame; on failure the guess rolls back by itself and `onError` gets the error.
 * Guesses in flight are applied over the current value in order. Use it only for methods that await their effects.
 */
export function useOptimisticCall<T, G>(
  value: T,
  apply: (value: T, guess: G) => T,
  onError: (error: unknown) => void,
): readonly [
  shown: T,
  run: (guess: G, call: () => Promise<unknown>) => void,
  pending: boolean,
] {
  const [shown, add] = useOptimistic(value, apply);
  const [pending, start] = useTransition();
  const run = useCallback(
    (guess: G, call: () => Promise<unknown>) =>
      start(async () => {
        add(guess);
        try {
          await call();
        } catch (error) {
          onError(error);
        }
      }),
    [add, onError],
  );
  return [shown, run, pending] as const;
}
