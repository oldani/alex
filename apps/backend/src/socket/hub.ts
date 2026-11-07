import type { FastifyInstance } from "fastify";
import type { WebSocket } from "ws";
import {
  BACKGROUND_CONTEXT,
  withAbortSignal,
} from "@earendil-works/chord/context";
import { compile, lit, obj, opt, str, union } from "@earendil-works/pi-schema";
import type { ClientMessage, ServerMessage } from "@alex/protocol";
import {
  listConversations,
  observeConversations,
  watchConversation,
  type Agent,
} from "../agent/index.js";
import { HttpError } from "../http/errors.js";

const id = str({ minLength: 1, maxLength: 200 });
const schema = compile(
  union([
    obj({ t: lit("ping") }),
    obj({ t: lit("unsub"), id }),
    obj({
      t: lit("sub"),
      id,
      topic: union([
        obj({ kind: lit("conversations") }),
        obj({ kind: lit("conversation"), conversationId: id, from: opt(id) }),
      ]),
    }),
  ]),
);
type Subscription = { stop: () => void; controller: AbortController };
export function socketHub(app: FastifyInstance, agent: Agent) {
  const sockets = new Set<WebSocket>();
  app.get("/api/socket", { websocket: true }, (socket) => {
    sockets.add(socket);
    const subscriptions = new Map<string, Subscription>();
    let lastSeen = Date.now();
    function send(message: ServerMessage) {
      if (socket.readyState === 1) socket.send(JSON.stringify(message));
    }
    function end(
      id: string,
      subscription: Subscription,
      reason: "stopped" | "ended" | "slow" | "failed",
      message?: string,
    ) {
      if (subscriptions.get(id) !== subscription) return;
      subscriptions.delete(id);
      subscription.controller.abort();
      subscription.stop();
      send({ t: "end", id, reason, ...(message ? { message } : {}) });
    }
    function deliver(
      id: string,
      subscription: Subscription,
      message: ServerMessage,
    ) {
      if (subscriptions.get(id) !== subscription) return;
      if (socket.bufferedAmount > 1024 * 1024) {
        end(id, subscription, "slow");
        return;
      }
      send(message);
    }
    async function subscribe(message: Extract<ClientMessage, { t: "sub" }>) {
      if (subscriptions.has(message.id)) {
        send({
          t: "error",
          id: message.id,
          error: {
            code: "bad_request",
            message: "Subscription ID already in use",
          },
        });
        return;
      }
      const sub: Subscription = {
        stop: () => {},
        controller: new AbortController(),
      };
      subscriptions.set(message.id, sub);
      try {
        if (message.topic.kind === "conversations") {
          deliver(message.id, sub, {
            t: "value",
            id: message.id,
            value: listConversations(agent),
          });
          if (subscriptions.get(message.id) !== sub) return;
          sub.stop = observeConversations(agent, () =>
            deliver(message.id, sub, {
              t: "value",
              id: message.id,
              value: listConversations(agent),
            }),
          );
        } else {
          const watch = await watchConversation(
            agent,
            message.topic.conversationId,
            {
              min: 50,
              ...(message.topic.from ? { from: message.topic.from } : {}),
            },
            withAbortSignal(sub.controller.signal, BACKGROUND_CONTEXT),
          );
          sub.stop = () => {
            void watch.stop();
          };
          if (subscriptions.get(message.id) !== sub) {
            sub.stop();
            return;
          }
          deliver(message.id, sub, {
            t: "value",
            id: message.id,
            value: watch.value,
          });
          watch.start(async (call) => {
            if (call.kind !== "value") return;
            const root = call.ops.length === 1 ? call.ops[0] : undefined;
            deliver(
              message.id,
              sub,
              root?.[0] === "r"
                ? { t: "value", id: message.id, value: root[1] }
                : { t: "ops", id: message.id, ops: [...call.ops] },
            );
          });
          void watch.closed.then((result) =>
            end(
              message.id,
              sub,
              result.kind === "failed" || result.kind === "listener_error"
                ? "failed"
                : result.kind === "ended"
                  ? "ended"
                  : "stopped",
            ),
          );
        }
      } catch (error) {
        if (subscriptions.get(message.id) !== sub) return;
        subscriptions.delete(message.id);
        sub.controller.abort();
        sub.stop();
        if (!(error instanceof HttpError))
          app.log.error({ err: error }, "Socket subscription failed");
        send({
          t: "error",
          id: message.id,
          error:
            error instanceof HttpError
              ? error.body.error
              : { code: "internal", message: "Unable to subscribe" },
        });
      }
    }
    // Attach synchronously: clients may send while asynchronous acquisition is pending.
    socket.on("message", (data) => {
      lastSeen = Date.now();
      let message: unknown;
      try {
        message = JSON.parse(data.toString());
      } catch {}
      if (!schema.check(message)) {
        send({
          t: "error",
          id: "",
          error: { code: "bad_request", message: "Invalid socket message" },
        });
        return;
      }
      if (message.t === "ping") send({ t: "pong" });
      else if (message.t === "unsub") {
        const sub = subscriptions.get(message.id);
        if (sub) end(message.id, sub, "stopped");
      } else void subscribe(message);
    });
    const heartbeat = setInterval(() => {
      if (Date.now() - lastSeen >= 60_000)
        socket.close(1001, "Heartbeat timeout");
    }, 5000);
    const unlisten = agent.onFailed((message) => {
      for (const [id, sub] of subscriptions) end(id, sub, "failed", message);
    });
    socket.on("error", (error) => app.log.warn({ err: error }, "Socket error"));
    socket.on("close", () => {
      clearInterval(heartbeat);
      unlisten();
      sockets.delete(socket);
      for (const sub of subscriptions.values()) {
        sub.controller.abort();
        sub.stop();
      }
      subscriptions.clear();
    });
  });
  app.addHook("preClose", async () => {
    for (const socket of sockets) socket.terminate();
  });
}
