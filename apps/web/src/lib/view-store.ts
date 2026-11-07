import { applyImmutable } from "@earendil-works/chord/delta";
import type { ServerMessage } from "@alex/protocol";
type Update = Extract<ServerMessage, { t: "value" | "ops" }>;

/**
 * An immutable replica of one subscription's value. A bad patch clears it and rethrows; the socket
 * client then reacquires a full value, so recovery has one owner.
 */
export function createViewStore<T>() {
  let value: T | undefined;
  let needsValue = true;
  const listeners = new Set<() => void>();
  return {
    apply(message: Update) {
      try {
        if (message.t === "value") {
          value = message.value as T;
          needsValue = false;
        } else {
          if (needsValue)
            throw new Error("Patch received before initial value");
          value = applyImmutable(value, message.ops);
        }
      } catch (error) {
        value = undefined;
        needsValue = true;
        for (const listener of listeners) listener();
        throw error;
      }
      for (const listener of listeners) listener();
    },
    getSnapshot: () => value,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
