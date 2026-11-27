import { createHost } from "@alex/app/v1";
import { webSocketLink } from "@earendil-works/chord";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createSignal, onSettled } from "solid-js";

export type Connection =
  | { kind: "connecting" }
  | { kind: "connected" }
  | { kind: "reconnecting"; retryAt: number }
  | { kind: "signed-out" };

export const RETRY_INITIAL_MS = 250;
export const RETRY_MAX_MS = 5000;
/** A socket open this long counted as working: the next retry starts at the initial delay again. */
export const STABLE_MS = 10_000;

export type Machine = {
  connection: Connection;
  /** Failed or short-lived attempts since the last stable one. */
  failures: number;
  openedAt: number | undefined;
};

export type ConnectionEvent =
  | { type: "opened"; at: number }
  | { type: "closed"; at: number }
  /** The retry timer fired. */
  | { type: "retry"; at: number }
  /** Back online, visible again, or focused: a pending retry runs now. */
  | { type: "wake"; at: number }
  /** `/owner/session` answered 401. */
  | { type: "unauthorized" };

/** What the driver does after a step: open a socket, or arm the retry timer for `retryAt`. */
export type Effect = { kind: "connect" } | { kind: "wait"; until: number };

export const initialMachine: Machine = {
  connection: { kind: "connecting" },
  failures: 0,
  openedAt: undefined,
};

export const backoff = (failures: number) =>
  Math.min(RETRY_MAX_MS, RETRY_INITIAL_MS * 2 ** failures);

/** The connection as a pure state machine: the driver feeds it socket and page events and runs its effects. */
export function step(
  machine: Machine,
  event: ConnectionEvent,
): { machine: Machine; effect?: Effect } {
  const { connection } = machine;
  if (connection.kind === "signed-out") return { machine };
  switch (event.type) {
    case "opened":
      return {
        machine: {
          connection: { kind: "connected" },
          failures: machine.failures,
          openedAt: event.at,
        },
      };
    case "closed": {
      const stable =
        machine.openedAt !== undefined &&
        event.at - machine.openedAt >= STABLE_MS;
      const failures = stable ? 0 : machine.failures;
      const retryAt = event.at + backoff(failures);
      return {
        machine: {
          connection: { kind: "reconnecting", retryAt },
          failures: failures + 1,
          openedAt: undefined,
        },
        effect: { kind: "wait", until: retryAt },
      };
    }
    case "retry":
    case "wake":
      if (connection.kind !== "reconnecting") return { machine };
      return {
        machine: { ...machine, connection: { kind: "connecting" } },
        effect: { kind: "connect" },
      };
    case "unauthorized":
      return {
        machine: { ...machine, connection: { kind: "signed-out" } },
      };
  }
}

const RELOAD_KEY = "alex-web2-contract-reload";

/** Reloads once for a newer server's contracts; the flag keeps a mismatch the reload can't fix from looping. */
export function reloadForMismatch() {
  if (sessionStorage.getItem(RELOAD_KEY)) return;
  sessionStorage.setItem(RELOAD_KEY, "1");
  location.reload();
}

export type ChordHost = ReturnType<typeof createHost>;

/**
 * The page's one `/chord` socket, owned by the current reactive owner: reconnects with backoff, retries at once on
 * `online`, `visibilitychange` and `focus`, and sends a signed-out device to `/signin`.
 */
export function createConnection() {
  const host = createHost({
    onError: (error) => {
      if (
        error.kind === "protocol_error" &&
        /handshake: protocol/.test(String(error.error))
      )
        reloadForMismatch();
    },
  });
  const [machine, setMachine] = createSignal<Machine>(initialMachine, {
    ownedWrite: true,
  });
  let current = initialMachine;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let socket: WebSocket | undefined;
  let stopped = false;

  const dispatch = (event: ConnectionEvent) => {
    const next = step(current, event);
    current = next.machine;
    setMachine(current);
    if (next.effect?.kind === "connect") open();
    if (next.effect?.kind === "wait") {
      clearTimeout(timer);
      timer = setTimeout(
        () => dispatch({ type: "retry", at: Date.now() }),
        Math.max(0, next.effect.until - Date.now()),
      );
      void checkSession();
    }
  };

  async function checkSession() {
    try {
      const response = await fetch("/owner/session", {
        signal: AbortSignal.timeout(5000),
      });
      if (response.status !== 401) return;
      dispatch({ type: "unauthorized" });
      clearTimeout(timer);
      location.replace("/signin");
    } catch {
      // A network failure is retried, not a sign-out.
    }
  }

  function open() {
    if (stopped) return;
    const next = new WebSocket(
      new URL("/chord", location.origin.replace(/^http/, "ws")),
    );
    socket = next;
    let closed = false;
    next.addEventListener("open", () => {
      if (socket === next) dispatch({ type: "opened", at: Date.now() });
    });
    next.addEventListener("close", () => {
      if (closed) return;
      closed = true;
      if (socket === next && !stopped)
        dispatch({ type: "closed", at: Date.now() });
    });
    host.connect(
      webSocketLink(next),
      { principal: { kind: "server" } },
      BACKGROUND_CONTEXT,
    );
  }

  const [loaded, setLoaded] = createSignal(false);
  const ready = host.load([], BACKGROUND_CONTEXT);
  onSettled(() => {
    const wake = () => {
      if (document.visibilityState === "visible")
        dispatch({ type: "wake", at: Date.now() });
    };
    window.addEventListener("online", wake);
    window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", wake);
    void ready.then(() => {
      if (stopped) return;
      setLoaded(true);
      open();
    });
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("online", wake);
      window.removeEventListener("focus", wake);
      document.removeEventListener("visibilitychange", wake);
      socket?.close();
    };
  });

  return {
    host,
    /** Holds wait for this: a host refuses them before it loads. */
    loaded,
    connection: () => machine().connection,
  };
}
