import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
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
import {
  pendingMessages,
  placedRequests,
  shownByServer,
  type Shown,
} from "./reconcile";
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
  const busy = useReplicaState(replica, (s) =>
    s.view ? isBusy(s.view.docs["pi.live"]) : false,
  );
  const entries = useReplicaState(replica, (s) => s.view?.entries);
  const inbox = useReplicaState(replica, (s) => s.view?.docs["pi.inbox"]);
  const shown = useMemo<Shown>(
    () => ({
      placed: placedRequests(entries ?? []),
      queued: new Set(queue(inbox).map((item) => String(item.id))),
    }),
    [entries, inbox],
  );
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
        const { submissionId } = await chat.send(
          {
            content: message.text,
            requestId: message.id,
            whenBusy: message.whenBusy,
            ...(message.typed === undefined ? {} : { typed: message.typed }),
            ...(message.comments
              ? {
                  comments: message.comments.map(({ id, text }) => ({
                    id,
                    text,
                  })),
                }
              : {}),
          },
          BACKGROUND_CONTEXT,
        );
        return { submissionId };
      },
      refused,
      restore: (message, error) => {
        // The comments stay in the conversation's comments: the server didn't clear them.
        restoreComposerText(id, [message.typed ?? message.text]);
        onErrorRef.current(errorMessage(error));
      },
    });
    return () => outbox.connect(undefined);
  }, [outbox, id, replica, live]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a message accepted after its entry arrived settles on the outbox's change.
  useEffect(() => {
    outbox?.settle((message) => shownByServer(message, shown));
  }, [outbox, shown, outgoing]);
  // Leaving the page loses what the outbox has not delivered: the browser asks first.
  useEffect(() => {
    if (outgoing.every((message) => message.sent)) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [outgoing]);
  const pending = useMemo<Pending[]>(
    () => pendingMessages(outgoing, shown, busy),
    [outgoing, shown, busy],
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
    add(
      text: string,
      whenBusy: Outgoing["whenBusy"],
      comments?: Pick<Outgoing, "typed" | "comments">,
    ) {
      if (!outbox) return;
      const requestId = uuidv7();
      outbox.add({
        ...outgoingMessage(requestId, text, whenBusy),
        ...comments,
      });
    },
    takeUnsent: () => outbox?.takeUnsent() ?? [],
  };
}
/** `text` is the whole message; see `Outgoing` for `typed` and `comments`. */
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
