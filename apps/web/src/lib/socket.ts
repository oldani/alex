import type { Op } from "@earendil-works/chord/delta";
import {
  arr,
  compile,
  lit,
  obj,
  oneOf,
  opt,
  str,
  union,
  unknown,
  type Schema,
  type Static,
} from "@earendil-works/pi-schema";
import type {
  ClientMessage,
  Equals,
  ServerMessage,
  Topic,
} from "@alex/protocol";
import { errorSchema } from "./api";
import type { ConversationTranscript } from "./conversation-transcript";

const RETRY_MIN_MS = 500;
const RETRY_MAX_MS = 10_000;
const PING_INTERVAL_MS = 25_000;
const HEARTBEAT_TIMEOUT_MS = 60_000;

// Only the envelope is checked here; applyImmutable validates each operation and path.
const ops = arr(unknown()) as Schema<Op[]>;
const serverMessage = union([
  obj({ t: lit("value"), id: str(), value: unknown() }),
  obj({ t: lit("ops"), id: str(), ops }),
  obj({
    t: lit("end"),
    id: str(),
    reason: oneOf(["stopped", "ended", "slow", "failed"]),
    message: opt(str()),
  }),
  obj({ t: lit("error"), id: str(), error: errorSchema }),
  obj({ t: lit("pong") }),
]);
// Fails to compile when the schema and the protocol type drift apart.
true satisfies Equals<Static<typeof serverMessage>, ServerMessage>;
const envelope = compile(serverMessage);
export type ConnectionState =
  | { kind: "idle" | "connecting" | "connected" }
  | { kind: "reconnecting"; retryAt: number };
type Handlers = {
  message: (message: Exclude<ServerMessage, { t: "pong" }>) => void;
  // Read ConversationTranscript.resume here; no stale cursor captured at attachment.
  resume?: () => ConversationTranscript["resume"];
};
export function createSocketClient() {
  /** Keyed by wire ID; `id` follows the entry when a resubscription renames it. */
  type Active = { id: string; topic: Topic; handlers: Handlers };
  const active = new Map<string, Active>();
  const listeners = new Set<() => void>();
  let state: ConnectionState = { kind: "idle" };
  let socket: WebSocket | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let ping: ReturnType<typeof setInterval> | undefined;
  let backoff = RETRY_MIN_MS;
  let nextId = 0;
  let lastMessage = 0;
  function update(next: ConnectionState) {
    state = next;
    for (const listener of listeners) listener();
  }
  function send(message: ClientMessage) {
    if (socket?.readyState === WebSocket.OPEN)
      socket.send(JSON.stringify(message));
  }
  function sub(id: string) {
    const subscription = active.get(id);
    if (!subscription) return;
    const { topic, handlers } = subscription;
    const resume =
      topic.kind === "conversation" ? handlers.resume?.() : undefined;
    send({
      t: "sub",
      id,
      topic:
        topic.kind === "conversation" && resume
          ? {
              kind: "conversation",
              conversationId: topic.conversationId,
              ...(resume.from !== undefined
                ? { from: String(resume.from) }
                : {}),
            }
          : topic,
    });
  }
  function resubscribe(id: string) {
    const subscription = active.get(id);
    if (!subscription) return;
    active.delete(id);
    send({ t: "unsub", id });
    subscription.id = String(++nextId);
    active.set(subscription.id, subscription);
    sub(subscription.id);
  }
  function connect() {
    if (socket || active.size === 0) return;
    if (state.kind !== "reconnecting") update({ kind: "connecting" });
    const url = new URL("/api/socket", location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(url);
    socket = ws;
    ws.onopen = () => {
      if (socket !== ws) return;
      backoff = RETRY_MIN_MS;
      lastMessage = Date.now();
      update({ kind: "connected" });
      for (const id of active.keys()) sub(id);
      ping = setInterval(() => {
        if (Date.now() - lastMessage >= HEARTBEAT_TIMEOUT_MS)
          ws.close(1001, "Heartbeat timeout");
        else send({ t: "ping" });
      }, PING_INTERVAL_MS);
    };
    ws.onmessage = (event) => {
      if (socket !== ws) return;
      lastMessage = Date.now();
      let input: unknown;
      try {
        input = JSON.parse(String(event.data));
      } catch {
        ws.close(1002, "Invalid message");
        return;
      }
      if (!envelope.check(input)) {
        ws.close(1002, "Invalid message");
        return;
      }
      const message = input;
      if (message.t === "pong") return;
      const subscription = active.get(message.id);
      if (!subscription) return;
      try {
        subscription.handlers.message(message);
      } catch {
        // A bad patch invalidates that replica: acquire a new full value under a fresh ID,
        // so the old subscription's "end" can't reach the new one's handler.
        if (message.t === "value" || message.t === "ops")
          resubscribe(message.id);
        return;
      }
      if (
        (message.t === "end" &&
          (message.reason === "slow" || message.reason === "failed")) ||
        (message.t === "error" && message.error.code === "internal")
      ) {
        // Reconnect with backoff, rather than flooding a recovering backend.
        ws.close(1000, "Resubscribe");
      }
    };
    ws.onerror = () => ws.close();
    ws.onclose = () => {
      if (socket !== ws) return;
      socket = undefined;
      if (ping) clearInterval(ping);
      if (active.size === 0) {
        update({ kind: "idle" });
        return;
      }
      const delay = backoff;
      backoff = Math.min(backoff * 2, RETRY_MAX_MS);
      update({ kind: "reconnecting", retryAt: Date.now() + delay });
      retry = setTimeout(() => {
        retry = undefined;
        connect();
      }, delay);
    };
  }
  return {
    subscribe(topic: Topic, handlers: Handlers) {
      const subscription: Active = { id: String(++nextId), topic, handlers };
      active.set(subscription.id, subscription);
      if (socket?.readyState === WebSocket.OPEN) sub(subscription.id);
      else if (!retry) connect();
      return () => {
        active.delete(subscription.id);
        send({ t: "unsub", id: subscription.id });
        if (active.size === 0) {
          if (retry) clearTimeout(retry);
          if (ping) clearInterval(ping);
          retry = undefined;
          const old = socket;
          socket = undefined;
          old?.close();
          update({ kind: "idle" });
        }
      };
    },
    getSnapshot: () => state,
    subscribeConnection(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
export const socketClient = createSocketClient();
