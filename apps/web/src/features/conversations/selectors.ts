import type {
  AssistantMessage,
  ToolCall,
  ToolResultMessage,
  UserMessage,
} from "@earendil-works/pi-ai";
import type { EntryRecord, TranscriptItem } from "@earendil-works/pi-durable";
import type { ModelInfo } from "@plugins/providers/contract";
import {
  codemodeDetailsValidator,
  type View,
  type Transcript,
} from "./schemas";

type Docs = View["docs"];
type Live = Docs["pi.live"];
type ToolSlot = NonNullable<NonNullable<Live>["tools"]>[number];
// Selectors take one durable document: patches keep unchanged documents, so a component that reads
// only the inbox or usage doesn't re-render while an answer streams into pi.live.
export const isBusy = (live: Live) => live?.run !== undefined;
export const streaming = (live: Live) => live?.generation?.message;
export const runningTools = (live: Live) => live?.tools ?? [];
export const failure = (live: Live) => live?.runFailure;
export const retry = (live: Live) => live?.generation?.retry;
export const queue = (inbox: Docs["pi.inbox"]) =>
  (inbox?.items ?? []).filter((item) => item.mode !== "write");
/** The text parts of user content, for previews. */
export const textOf = (content: UserMessage["content"]) =>
  typeof content === "string"
    ? content
    : content
        .flatMap((part) => (part.type === "text" ? [part.text] : []))
        .join(" ");
/** Committed entries of a transcript, without paging markers. */
export const transcriptEntries = (transcript?: Pick<Transcript, "items">) =>
  transcript?.items.flatMap((item) =>
    item.kind === "entry" ? [item.entry] : [],
  ) ?? [];
export function contextUsage(
  entries: readonly EntryRecord[],
  model?: Pick<ModelInfo, "contextWindow">,
) {
  for (let index = entries.length - 1; index >= 0; index--) {
    const message = entries[index]?.model?.find(
      (message) => message.role === "assistant",
    );
    if (message?.role === "assistant") {
      const tokens =
        message.usage.input +
        message.usage.cacheRead +
        message.usage.cacheWrite;
      return {
        tokens,
        percent: model ? (tokens / model.contextWindow) * 100 : 0,
      };
    }
  }
  return { tokens: 0, percent: 0 };
}

/** One tool call a codemode script made: live from `pi.live.nestedTools`, then from the result's details. */
export type NestedCall = {
  key: string;
  name: string;
  /** Compact JSON of the arguments. */
  args: string;
  status: "running" | "waiting" | "ok" | "error" | "cancelled";
  durationMs?: number;
  error?: string;
  /** Running output, while live. */
  output?: string;
  /** The call's details for UIs: its live ones, then those a hook kept in the script's result. */
  details?: unknown;
};
const ARGS_PREVIEW_CHARS = 200;
const preview = (value: unknown) => {
  const text = JSON.stringify(value);
  return text.length > ARGS_PREVIEW_CHARS
    ? `${text.slice(0, ARGS_PREVIEW_CHARS - 1)}…`
    : text;
};

/** The nested calls of a tool call: its result's list once it has one, otherwise its live nested slots. */
function nestedCalls(
  callId: string,
  live: Live,
  result: ToolResultMessage | undefined,
): NestedCall[] | undefined {
  if (result)
    return codemodeDetailsValidator.check(result.details)
      ? result.details.calls.map((call) => ({
          key: String(call.id),
          name: call.name,
          args: call.args,
          status: call.status,
          ...(call.durationMs === undefined
            ? {}
            : { durationMs: call.durationMs }),
          ...(call.error === undefined ? {} : { error: call.error }),
          ...(call.details === undefined ? {} : { details: call.details }),
        }))
      : undefined;
  const slots = (live?.nestedTools ?? []).filter(
    (slot) => slot.parentCallId === callId,
  );
  if (slots.length === 0) return undefined;
  return slots.map((slot) => {
    const summary = slot.summary;
    return {
      key: slot.callId,
      name: slot.name,
      args: preview(slot.arguments),
      status:
        slot.status === "sleeping" || slot.status === "waiting"
          ? "waiting"
          : slot.status !== "done"
            ? "running"
            : summary?.isError
              ? "error"
              : "ok",
      ...(summary?.durationMs === undefined
        ? {}
        : { durationMs: summary.durationMs }),
      ...(summary?.error === undefined ? {} : { error: summary.error }),
      ...(slot.output ? { output: slot.output } : {}),
      ...(slot.details === undefined ? {} : { details: slot.details }),
    };
  });
}

/** `entryId`: the committed entry an item shows (none for a streaming answer), to scroll to a search hit. */
type Base = { key: string; entryId?: number };
export type RenderItem =
  | (Base & {
      kind: "user";
      content: UserMessage["content"];
      /** A message sent from this page that the server doesn't show yet. */
      outgoing?: "sending" | "queued";
      /** A committed message the owner typed: Edit continues before it. */
      editable?: boolean;
    })
  | (Base & {
      kind: "assistantText";
      text: string;
      /** A turn's final answer (the last text of a committed message without tool calls). */
      answer?: boolean;
      /** An answer something follows: Branch from here continues after it. */
      branchable?: boolean;
    })
  | (Base & { kind: "thinking"; text: string; redacted: boolean })
  | (Base & {
      kind: "toolCall";
      call: ToolCall;
      slot?: ToolSlot;
      result?: ToolResultMessage;
      data?: EntryRecord["data"];
      nested?: NestedCall[];
    })
  | (Base & { kind: "system" | "reset" | "compaction" })
  | (Base & { kind: "error"; text: string })
  | (Base & { kind: "loadEarlier" })
  | (Base & { kind: "gap"; gap: Extract<TranscriptItem, { kind: "gap" }> });

/** Assistant keys use the preceding entry + part position, so a committed entry replaces its partial in place. */
export function toItems(transcript?: Transcript): RenderItem[] {
  if (!transcript) return [];
  const entries = transcriptEntries(transcript);
  const results = new Map<
    string,
    { message: ToolResultMessage; data: EntryRecord["data"] }
  >();
  for (const entry of entries)
    for (const message of entry.model ?? [])
      if (message.role === "toolResult")
        results.set(message.toolCallId, { message, data: entry.data });
  // The view has been validated at the socket boundary, including known documents.
  const live = transcript.docs["pi.live"];
  const slots = new Map<string, ToolSlot>();
  for (const slot of live?.tools ?? []) slots.set(slot.callId, slot);
  const items: RenderItem[] = [];
  function assistant(
    message: AssistantMessage,
    base: string,
    entryId?: number,
  ) {
    // Branching mid-turn would cut a tool call from its result: only a committed message without one is an answer.
    const answer =
      entryId !== undefined &&
      !message.content.some((part) => part.type === "toolCall")
        ? message.content.reduce(
            (last, part, index) => (part.type === "text" ? index : last),
            -1,
          )
        : -1;
    message.content.forEach((part, index) => {
      const key = `${base}:${index}`;
      const at = entryId === undefined ? {} : { entryId };
      switch (part.type) {
        case "text":
          items.push({
            kind: "assistantText",
            key,
            ...at,
            text: part.text,
            ...(index === answer ? { answer: true } : {}),
          });
          break;
        case "thinking":
          items.push({
            kind: "thinking",
            key,
            ...at,
            text: part.thinking,
            redacted: part.redacted ?? false,
          });
          break;
        case "toolCall": {
          const result = results.get(part.id);
          const slot = slots.get(part.id);
          const nested = nestedCalls(part.id, live, result?.message);
          items.push({
            kind: "toolCall",
            key,
            ...at,
            call: part,
            ...(slot ? { slot } : {}),
            ...(result ? { result: result.message, data: result.data } : {}),
            ...(nested ? { nested } : {}),
          });
          break;
        }
      }
    });
    if (message.stopReason === "error" || message.stopReason === "aborted")
      items.push({
        kind: "error",
        key: `${base}:error`,
        text:
          message.errorMessage ||
          (message.stopReason === "aborted"
            ? "Stopped"
            : "The model returned an error"),
      });
  }
  let previous = "start";
  for (const item of transcript.items) {
    if (item.kind === "earlier") {
      items.push({ kind: "loadEarlier", key: "earlier" });
      continue;
    }
    if (item.kind === "gap") {
      items.push({ kind: "gap", key: `gap:${item.after}`, gap: item });
      continue;
    }
    const entry = item.entry;
    if (entry.kind === "pi.reset" || entry.kind === "pi.compaction")
      items.push({
        key: String(entry.id),
        kind: entry.kind === "pi.reset" ? "reset" : "compaction",
      });
    for (const message of entry.model ?? []) {
      if (message.role === "user")
        items.push({
          kind: "user",
          key: String(entry.id),
          entryId: entry.id,
          content: message.content,
          ...((entry.kind === "alex.user" || entry.kind === "pi.user") &&
          entry.head === undefined
            ? { editable: true }
            : {}),
        });
      if (message.role === "assistant")
        assistant(message, `after:${previous}`, entry.id);
    }
    previous = String(entry.id);
  }
  const partial = live?.generation;
  if (partial?.message) assistant(partial.message, `after:${previous}`);
  return items;
}

/**
 * The transcript's items with the messages sent from this page that the server doesn't show yet, after the window:
 * "sending" until accepted, "queued" for an accepted follow-up waiting behind a run.
 */
export function withOutgoing(
  items: RenderItem[],
  pending: readonly {
    item: Extract<RenderItem, { kind: "user" }>;
    status: "sending" | "queued" | "sent";
  }[],
): RenderItem[] {
  if (!pending.length) return items;
  return [
    ...items,
    ...pending.map(({ item, status }) =>
      status === "sent" ? item : { ...item, outgoing: status },
    ),
  ];
}

/** Marks the answers a user message follows (committed or outgoing): on the current branch's last one, Branch from here would do nothing. */
export function withBranchPoints(items: RenderItem[]): RenderItem[] {
  let followed = false;
  const marked = [...items];
  for (let index = marked.length - 1; index >= 0; index--) {
    const item = marked[index];
    if (item?.kind === "user") followed = true;
    else if (item?.kind === "assistantText" && item.answer && followed)
      marked[index] = { ...item, branchable: true };
  }
  return marked;
}
