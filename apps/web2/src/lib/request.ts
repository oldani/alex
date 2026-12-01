import { createSignal } from "solid-js";

/**
 * A one-off request from one part of the page to another, such as "show this search hit". Each `send` is a new
 * request, even with an equal value; the receiver `take`s it once it's done, and it reads as none from then on.
 */
export function createRequest<T>() {
  const [pending, setPending] = createSignal<{ value: T } | undefined>(
    undefined,
    { ownedWrite: true },
  );
  // Signal reads lag writes until the next flush: this copy is always the latest.
  let current: { value: T } | undefined;
  return {
    /** Asks for `value`, replacing a request not taken yet. */
    send(value: T) {
      current = { value };
      setPending(current);
    },
    /** The request waiting, tracked: a new box for each send, so a receiver can tell two apart. */
    pending,
    /** Whether a request waits, read without tracking. */
    waiting: () => current !== undefined,
    /** Ends the request waiting and returns it. */
    take(): T | undefined {
      const taken = current;
      current = undefined;
      setPending(undefined);
      return taken?.value;
    },
  };
}

export type Request<T> = ReturnType<typeof createRequest<T>>;
