import { createHost, type Contract, type Reference } from "@alex/app/v1";
import { webSocketLink, type RefState } from "@earendil-works/chord";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { useHold, useRefState } from "@earendil-works/chord/react";
import { useEffect, useState } from "react";
import type { ParamsOf } from "@earendil-works/chord";
import { keepConnected, browserEnvironment } from "./reconnect";
export type ConnectionState =
  | { kind: "connecting" }
  | { kind: "connected" }
  | { kind: "reconnecting"; retryAt: number }
  | { kind: "signed-out" };
let connection: ConnectionState = { kind: "connecting" };
const listeners = new Set<() => void>();
const changed = (value: ConnectionState) => {
  connection = value;
  for (const fn of listeners) fn();
};
export const subscribeConnection = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
export const connectionSnapshot = () => connection;
export function reloadForMismatch() {
  const key = "alex-contract-reload";
  if (sessionStorage.getItem(key)) return;
  sessionStorage.setItem(key, "1");
  location.reload();
}
export const host = createHost({
  onError: (error) => {
    if (
      error.kind === "protocol_error" &&
      String(error.error).startsWith("handshake:")
    )
      reloadForMismatch();
  },
});
const ready = host.load([], BACKGROUND_CONTEXT);
export async function startChord() {
  await ready;
  return keepConnected({
    open(events) {
      const socket = new WebSocket(
        new URL("/chord", location.origin.replace(/^http/, "ws")),
      );
      socket.addEventListener("open", () => events.opened());
      socket.addEventListener("message", () => events.received());
      socket.addEventListener("close", (e) =>
        events.closed(e.code, e.reason, e.wasClean),
      );
      const link = webSocketLink(socket);
      // The host and the reconnect loop each own their own close listener.
      let closed = false;
      let notify: () => void = () => {};
      const close = () => {
        if (closed) return;
        closed = true;
        notify();
      };
      socket.addEventListener("close", close);
      host.connect(link, { principal: { kind: "server" } }, BACKGROUND_CONTEXT);
      return {
        onClose: (handler) => {
          notify = () => handler("socket closed");
          if (closed) notify();
        },
        close: () => {
          link.close();
          close();
        },
      };
    },
    onConnected: (connected) =>
      changed(
        connected
          ? { kind: "connected" }
          : { kind: "reconnecting", retryAt: Date.now() },
      ),
    onRetry: (retryAt) => changed({ kind: "reconnecting", retryAt }),
    async canRetry() {
      try {
        const response = await fetch("/owner/session", {
          signal: AbortSignal.timeout(5000),
        });
        if (response.status === 401) {
          changed({ kind: "signed-out" });
          location.replace("/signin");
          return false;
        }
      } catch {
        /* A network failure is retried, not treated as a sign-out. */
      }
      return true;
    },
    environment: browserEnvironment("alex"),
  });
}
function checkState(state: RefState | undefined) {
  if (
    state?.kind === "failed" &&
    state.cause.error.code === "contract_mismatch"
  )
    reloadForMismatch();
}
export function useContract<C extends Contract>(Type: C, params: ParamsOf<C>) {
  const ref = useHold(Type, params);
  const state = useRefState(ref);
  useEffect(() => checkState(state), [state]);
  return {
    ref,
    error:
      state?.kind === "failed"
        ? state.cause.error.message
        : state?.kind === "ended"
          ? state.error.message
          : "",
  };
}
/**
 * `useHold` with a disabled form (Chord 1.5.2's has none): no params, no hold. The new-conversation page must not
 * hold `Chat`, which would start a worker.
 */
export function useOptionalHold<C extends Contract>(
  Type: C,
  params: ParamsOf<C> | undefined,
): Reference<C> | undefined {
  const key = params === undefined ? undefined : JSON.stringify(params);
  const [held, setHeld] = useState<{ key: string; ref: Reference<C> }>();
  useEffect(() => {
    if (key === undefined) return;
    const ref = host.hold(Type, JSON.parse(key), BACKGROUND_CONTEXT);
    setHeld({ key, ref });
    return () => ref.release();
  }, [Type, key]);
  const ref = held?.key === key ? held?.ref : undefined;
  const state = useRefState(ref);
  useEffect(() => checkState(state), [state]);
  return ref;
}
export async function withContract<C extends Contract, T>(
  Type: C,
  params: ParamsOf<C>,
  action: (ref: Reference<C>) => Promise<T>,
) {
  await ready;
  const ref = await host.get(Type, params, BACKGROUND_CONTEXT);
  try {
    return await action(ref);
  } finally {
    ref.release();
  }
}
