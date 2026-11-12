import {
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  useCallback,
} from "react";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { connectionSnapshot, subscribeConnection } from "@/lib/chord";
import { errorMessage } from "@/lib/api";
import { uuidv7 } from "@/lib/ids";
import {
  type Replica,
  useReplicaState,
} from "@/features/conversations/use-conversation";
import { isBusy, queue } from "@/features/conversations/selectors";
import { type Outgoing, outboxOf, refused } from "./outbox";
import { restoreComposerText } from "./composer-text";

/** A message the transcript shows after its window until the server shows it. */
export type Pending = Outgoing & { status: "sending" | "queued" | "sent" };

/**
 * The conversation's outbox, connected while its `Chat` reference is live and the link is up. Returns the messages
 * the server doesn't show yet, `add` for the composer, and `takeUnsent` for Stop.
 */
export function useOutbox(
  id: string | undefined,
  replica: Replica | undefined,
  onError: (message: string) => void,
) {
  const outbox = useMemo(() => (id ? outboxOf(id) : undefined), [id]);
  const outgoing = useSyncExternalStore(
    outbox?.subscribe ?? noop,
    outbox?.snapshot ?? none,
  );
  const connection = useSyncExternalStore(
    subscribeConnection,
    connectionSnapshot,
  );
  const live =
    useReplicaState(replica, (s) => s.state?.kind === "live") &&
    connection.kind === "connected";
  const newest = useReplicaState(
    replica,
    (s) => s.view?.entries.at(-1)?.id ?? 0,
  );
  const busy = useReplicaState(replica, (s) =>
    s.view ? isBusy(s.view.docs["pi.live"]) : false,
  );
  const inbox = useReplicaState(replica, (s) => s.view?.docs["pi.inbox"]);
  const queued = useMemo(
    () => new Set(queue(inbox).map((item) => String(item.id))),
    [inbox],
  );
  // Where each message's first send started: the newest entry then, and whether a run was busy.
  const started = useRef(
    new Map<string, { after: number; idle: boolean }>(),
  ).current;
  const latest = useRef({ newest, busy });
  latest.current = { newest, busy };
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  useEffect(() => {
    if (!outbox || !id || !replica || !live) {
      outbox?.connect(undefined);
      return;
    }
    outbox.connect({
      send: async (message) => {
        const chat = replica.chat;
        if (chat.variant !== "owner") throw new Error("Not connected");
        // The first try's: a retry after a lost answer must not count the entry the first one wrote.
        const start = started.get(message.id) ?? {
          after: latest.current.newest,
          idle: !latest.current.busy,
        };
        started.set(message.id, start);
        const { submissionId } = await chat.send(
          {
            content: message.text,
            requestId: message.id,
            whenBusy: message.whenBusy,
          },
          BACKGROUND_CONTEXT,
        );
        return { submissionId, after: start.after };
      },
      refused,
      restore: (message, error) => {
        restoreComposerText(id, [message.text]);
        onErrorRef.current(errorMessage(error));
      },
    });
    return () => outbox.connect(undefined);
  }, [outbox, id, replica, live, started]);
  /** Shown by the server: its entry is in the window, or it is listed as queued while a run is busy. */
  const shown = useCallback(
    (message: Outgoing) =>
      message.sent !== undefined &&
      ((!started.get(message.id)?.idle &&
        queued.has(message.sent.submissionId)) ||
        newest > message.sent.after),
    [started, queued, newest],
  );
  useEffect(() => {
    outbox?.settle(shown);
    for (const key of started.keys())
      if (!outgoing.some((message) => message.id === key)) started.delete(key);
  }, [outbox, shown, started, outgoing]);
  // Leaving the page loses what the outbox has not delivered: the browser asks first.
  useEffect(() => {
    if (outgoing.every((message) => message.sent)) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [outgoing]);
  const pending = useMemo<Pending[]>(
    () =>
      outgoing
        .filter((message) => {
          const start = started.get(message.id);
          return !shown(message) && (!start || newest <= start.after);
        })
        .map((message) => ({
          ...message,
          status: !message.sent
            ? "sending"
            : busy && message.whenBusy === "followUp"
              ? "queued"
              : "sent",
        })),
    [outgoing, shown, started, newest, busy],
  );
  return {
    pending,
    /** Submissions still shown as outgoing messages; the queue list leaves them out. */
    pendingSubmissions: useMemo(
      () =>
        new Set(
          pending.flatMap((message) =>
            message.sent ? [message.sent.submissionId] : [],
          ),
        ),
      [pending],
    ),
    add(text: string, whenBusy: Outgoing["whenBusy"]) {
      if (!outbox) return;
      const requestId = uuidv7();
      outbox.add(outgoingMessage(requestId, text, whenBusy));
    },
    takeUnsent: () => outbox?.takeUnsent() ?? [],
  };
}
export function outgoingMessage(
  id: string,
  text: string,
  whenBusy: Outgoing["whenBusy"],
): Outgoing {
  return {
    id,
    text,
    whenBusy,
    item: { kind: "user", key: `outgoing:${id}`, content: text },
  };
}
const noop = () => () => {};
const empty: readonly Outgoing[] = [];
const none = () => empty;
