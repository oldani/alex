import type { FastifyInstance } from "fastify";
import type { WatchEnd } from "@earendil-works/chord";
import {
  BACKGROUND_CONTEXT,
  withAbortSignal,
} from "@earendil-works/chord/context";
import {
  compile,
  lit,
  obj,
  opt,
  str,
  union,
  type Static,
} from "@earendil-works/pi-schema";
import type { ClientMessage, Equals, ServerMessage } from "@alex/protocol";
import {
  listConversations,
  observeConversations,
  watchConversation,
  type Agent,
} from "../agent/index.js";
import { toApiError } from "../http/errors.js";

const HEARTBEAT_TIMEOUT_MS = 60_000;
const HEARTBEAT_CHECK_MS = 5000;
const MAX_BUFFERED_BYTES = 1024 * 1024;
const WINDOW_MIN_ENTRIES = 50;

const id = str({ minLength: 1, maxLength: 200 });
const clientMessage = union([
  obj({ t: lit("ping") }),
  obj({ t: lit("unsub"), id }),
  obj({
    t: lit("sub"),
    id,
    topic: union([
      obj({ kind: lit("conversations") }),
      obj({ kind: lit("providers") }),
      obj({ kind: lit("login"), loginId: id }),
      obj({ kind: lit("conversation"), conversationId: id, from: opt(id) }),
    ]),
  }),
]);
// Fails to compile when the schema and the protocol type drift apart.
true satisfies Equals<Static<typeof clientMessage>, ClientMessage>;
const schema = compile(clientMessage);

type EndReason = Extract<ServerMessage, { t: "end" }>["reason"];
/** A subscription is live until its controller aborts; teardown runs once, in `dispose`. */
type Subscription = { controller: AbortController; stop: () => void };

function endReason(end: WatchEnd): EndReason {
  switch (end.kind) {
    case "failed":
    case "listener_error":
      return "failed";
    case "ended":
      return "ended";
    case "stopped":
    case "aborted":
      return "stopped";
  }
}

export function socketHub(app: FastifyInstance, agent: Agent) {
  app.get("/api/socket", { websocket: true }, (socket) => {
    const subscriptions = new Map<string, Subscription>();
    let lastSeen = Date.now();

    function send(message: ServerMessage) {
      if (socket.readyState === socket.OPEN)
        socket.send(JSON.stringify(message));
    }
    /** Returns false when the subscription was already gone. */
    function dispose(subId: string, sub: Subscription) {
      if (sub.controller.signal.aborted) return false;
      sub.controller.abort();
      subscriptions.delete(subId);
      sub.stop();
      return true;
    }
    function end(
      subId: string,
      sub: Subscription,
      reason: EndReason,
      message?: string,
    ) {
      if (dispose(subId, sub))
        send({ t: "end", id: subId, reason, ...(message ? { message } : {}) });
    }
    function deliver(subId: string, sub: Subscription, message: ServerMessage) {
      if (sub.controller.signal.aborted) return;
      if (socket.bufferedAmount > MAX_BUFFERED_BYTES) end(subId, sub, "slow");
      else send(message);
    }

    async function subscribe(message: Extract<ClientMessage, { t: "sub" }>) {
      const subId = message.id;
      if (subscriptions.has(subId)) {
        send({
          t: "error",
          id: subId,
          error: {
            code: "bad_request",
            message: "Subscription ID already in use",
          },
        });
        return;
      }
      const sub: Subscription = {
        controller: new AbortController(),
        stop: () => {},
      };
      subscriptions.set(subId, sub);
      try {
        if (message.topic.kind === "login") {
          const { loginId } = message.topic;
          sub.stop = app.logins.subscribe(loginId, (value) =>
            deliver(subId, sub, { t: "value", id: subId, value }),
          );
          deliver(subId, sub, {
            t: "value",
            id: subId,
            value: app.logins.state(loginId),
          });
          return;
        }
        if (message.topic.kind === "providers") {
          // Serialize snapshots so an older auth read cannot overwrite a newer one.
          let tail = Promise.resolve();
          const update = () => {
            tail = tail
              .then(async () => {
                if (sub.controller.signal.aborted) return;
                const value = await app.providers.statuses();
                deliver(subId, sub, { t: "value", id: subId, value });
              })
              .catch(() =>
                end(subId, sub, "failed", "Unable to load providers"),
              );
          };
          sub.stop = app.providers.subscribe(update);
          update();
          return;
        }
        if (message.topic.kind === "conversations") {
          const value = () => listConversations(agent);
          deliver(subId, sub, { t: "value", id: subId, value: value() });
          if (sub.controller.signal.aborted) return;
          sub.stop = observeConversations(agent, () =>
            deliver(subId, sub, { t: "value", id: subId, value: value() }),
          );
          return;
        }
        const { conversationId, from } = message.topic;
        const watch = await watchConversation(
          agent,
          conversationId,
          { min: WINDOW_MIN_ENTRIES, ...(from ? { from } : {}) },
          withAbortSignal(sub.controller.signal, BACKGROUND_CONTEXT),
        );
        if (sub.controller.signal.aborted) {
          void watch.stop();
          return;
        }
        sub.stop = () => void watch.stop();
        deliver(subId, sub, { t: "value", id: subId, value: watch.value });
        watch.start(async (call) => {
          if (call.kind !== "value") return;
          const root = call.ops.length === 1 ? call.ops[0] : undefined;
          deliver(
            subId,
            sub,
            root?.[0] === "r"
              ? { t: "value", id: subId, value: root[1] }
              : { t: "ops", id: subId, ops: [...call.ops] },
          );
        });
        void watch.closed.then((result) => end(subId, sub, endReason(result)));
      } catch (error) {
        if (!dispose(subId, sub)) return;
        const mapped = toApiError(error);
        if (!mapped.expected)
          app.log.error({ err: error }, "Socket subscription failed");
        send({
          t: "error",
          id: subId,
          error: mapped.expected
            ? mapped.error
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
      } catch {
        // Reported below as an invalid message.
      }
      if (!schema.check(message)) {
        send({
          t: "error",
          id: "",
          error: { code: "bad_request", message: "Invalid socket message" },
        });
        return;
      }
      switch (message.t) {
        case "ping":
          send({ t: "pong" });
          break;
        case "unsub": {
          const sub = subscriptions.get(message.id);
          if (sub) end(message.id, sub, "stopped");
          break;
        }
        case "sub":
          void subscribe(message);
          break;
      }
    });
    const heartbeat = setInterval(() => {
      if (Date.now() - lastSeen >= HEARTBEAT_TIMEOUT_MS)
        socket.close(1001, "Heartbeat timeout");
    }, HEARTBEAT_CHECK_MS);
    const unlisten = agent.onFailed((message) => {
      for (const [subId, sub] of subscriptions)
        end(subId, sub, "failed", message);
    });
    socket.on("error", (error) => app.log.warn({ err: error }, "Socket error"));
    socket.on("close", () => {
      clearInterval(heartbeat);
      unlisten();
      for (const [subId, sub] of subscriptions) dispose(subId, sub);
    });
  });
}

/** Ends every socket at shutdown, so `app.close()` doesn't wait for clients. */
export function terminateSockets(app: FastifyInstance) {
  for (const client of app.websocketServer.clients) client.terminate();
  app.websocketServer.close();
}
