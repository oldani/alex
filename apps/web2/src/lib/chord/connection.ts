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

/** A socket not open after this long is given up: browsers have no handshake timeout. */
export const CONNECT_TIMEOUT_MS = 20_000;
/** Chord pings a link silent for 15 s: an open socket silent longer than this is presumed dead. */
export const STALE_MS = 25_000;
/** After a wake, messages held while the page slept get this long to arrive before the socket is judged. */
export const WAKE_GRACE_MS = 1000;

/**
 * What the driver does after a step: open a socket, arm the retry timer for `until`, or check whether an open socket
 * went silent while the page slept.
 */
export type Effect =
  | { kind: "connect" }
  | { kind: "wait"; until: number }
  | { kind: "check-stale" };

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
      if (event.type === "wake" && connection.kind === "connected")
        return { machine, effect: { kind: "check-stale" } };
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
 * The page's one `/chord` socket, owned by the current reactive owner: one attempt at a time, given up when its handshake
 * stalls; reconnects with backoff, retries at once on `online`, `visibilitychange` and `focus`, replaces a socket that
 * went silent while the page slept, and sends a signed-out device to `/signin`. Cleanup stops every timer and socket.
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
  /** The one socket attempt; everything an older one reports is ignored. */
  let attempt:
    | {
        socket: WebSocket;
        lastMessage: number;
        ended: boolean;
        timers: Set<ReturnType<typeof setTimeout>>;
      }
    | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let session: AbortController | undefined;
  let stopped = false;

  const dispatch = (event: ConnectionEvent) => {
    if (stopped) return;
    const next = step(current, event);
    current = next.machine;
    setMachine(current);
    const effect = next.effect;
    if (effect?.kind === "connect") open();
    if (effect?.kind === "check-stale") checkStale();
    if (effect?.kind === "wait") {
      clearTimeout(retry);
      retry = setTimeout(
        () => dispatch({ type: "retry", at: Date.now() }),
        Math.max(0, effect.until - Date.now()),
      );
      void checkSession();
    }
  };

  /** Ends the current attempt once: its timers stop, its socket closes, and the machine hears it closed. */
  const end = (ended: NonNullable<typeof attempt>) => {
    if (ended.ended) return;
    ended.ended = true;
    for (const timer of ended.timers) clearTimeout(timer);
    ended.socket.close();
    if (attempt === ended) dispatch({ type: "closed", at: Date.now() });
  };

  const later = (
    owner: NonNullable<typeof attempt>,
    ms: number,
    fn: () => void,
  ) => {
    const timer = setTimeout(() => {
      owner.timers.delete(timer);
      if (!owner.ended && attempt === owner) fn();
    }, ms);
    owner.timers.add(timer);
  };

  function checkStale() {
    const open = attempt;
    if (!open) return;
    later(
      open,
      Math.max(WAKE_GRACE_MS, open.lastMessage + STALE_MS + 1 - Date.now()),
      () => {
        if (Date.now() - open.lastMessage > STALE_MS) end(open);
      },
    );
  }

  /** Asks whether the device is still signed in; an answer for an older attempt is ignored. */
  async function checkSession() {
    session?.abort();
    const mine = new AbortController();
    session = mine;
    try {
      const response = await fetch("/owner/session", {
        signal: AbortSignal.any([mine.signal, AbortSignal.timeout(5000)]),
      });
      if (mine.signal.aborted || session !== mine || stopped) return;
      if (response.status !== 401) return;
      dispatch({ type: "unauthorized" });
      clearTimeout(retry);
      location.replace("/signin");
    } catch {
      // A network failure or a superseded check: retried, not a sign-out.
    }
  }

  function open() {
    if (stopped) return;
    const previous = attempt;
    attempt = undefined;
    if (previous) end(previous);
    session?.abort();
    const socket = new WebSocket(
      new URL("/chord", location.origin.replace(/^http/, "ws")),
    );
    const mine = {
      socket,
      lastMessage: Date.now(),
      ended: false,
      timers: new Set<ReturnType<typeof setTimeout>>(),
    };
    attempt = mine;
    let opened = false;
    later(mine, CONNECT_TIMEOUT_MS, () => {
      if (!opened) end(mine);
    });
    socket.addEventListener("open", () => {
      if (attempt !== mine || mine.ended) return;
      opened = true;
      mine.lastMessage = Date.now();
      dispatch({ type: "opened", at: Date.now() });
    });
    socket.addEventListener("message", () => {
      mine.lastMessage = Date.now();
    });
    socket.addEventListener("close", () => end(mine));
    host.connect(
      webSocketLink(socket),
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
      window.removeEventListener("online", wake);
      window.removeEventListener("focus", wake);
      document.removeEventListener("visibilitychange", wake);
      clearTimeout(retry);
      session?.abort();
      const last = attempt;
      stopped = true;
      if (last) end(last);
    };
  });

  return {
    host,
    /** Holds wait for this: a host refuses them before it loads. */
    loaded,
    connection: () => machine().connection,
  };
}
