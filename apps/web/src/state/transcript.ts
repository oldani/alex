import type {
  AssistantMessage,
  BranchView,
  Entry,
  Gap,
  Live,
  ToolCall,
  ToolResult,
  ToolSlot,
  UserContent,
} from "@/data/conversation-view";
import { codemodeDetails } from "@/data/conversation-view";

/** One tool call a codemode script made: live from `nestedTools`, then from the result's details. */
export type NestedCall = {
  key: string;
  name: string;
  /** The arguments as compact JSON. */
  args: string;
  status: "running" | "waiting" | "ok" | "error" | "cancelled";
  durationMs?: number;
  error?: string;
  output?: string;
  details?: unknown;
};

/** A tool call's progress: running or waiting until its result lands. */
export type ToolProgress = "running" | "waiting" | "done";

export type ToolItem = {
  kind: "tool";
  key: string;
  entryId?: number;
  call: ToolCall;
  slot?: ToolSlot;
  result?: ToolResult;
  /** The result entry's data, where diagnostics live. */
  data?: unknown;
  nested?: NestedCall[];
};

export type UserItem = {
  kind: "user";
  key: string;
  entryId?: number;
  content: UserContent;
  /** Sent from this page and not shown by the server yet. */
  outgoing?: "sending" | "queued";
  /** A message the owner typed: Edit continues before it. */
  editable?: boolean;
};

export type RenderItem =
  | UserItem
  | {
      kind: "text";
      key: string;
      entryId?: number;
      text: string;
      /** A turn's final answer that something follows: Branch from here continues after it. */
      branchable?: boolean;
      answer?: boolean;
    }
  | {
      kind: "thinking";
      key: string;
      text: string;
      redacted: boolean;
      running: boolean;
    }
  | ToolItem
  | { kind: "marker"; key: string; label: string }
  | { kind: "error"; key: string; text: string }
  | { kind: "earlier"; key: string }
  | { kind: "gap"; key: string; gap: Gap };

const PREVIEW = 200;
const preview = (value: unknown) => {
  const text = JSON.stringify(value) ?? "";
  return text.length > PREVIEW ? `${text.slice(0, PREVIEW - 1)}…` : text;
};

function nestedCalls(
  callId: string,
  live: Live | undefined,
  result: ToolResult | undefined,
): NestedCall[] | undefined {
  if (result)
    return codemodeDetails.check(result.details)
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
  if (!slots.length) return undefined;
  return slots.map((slot) => ({
    key: slot.callId,
    name: slot.name,
    args: preview(slot.arguments),
    status:
      slot.status === "sleeping" || slot.status === "waiting"
        ? "waiting"
        : slot.status !== "done"
          ? "running"
          : slot.summary?.isError
            ? "error"
            : "ok",
    ...(slot.summary?.durationMs === undefined
      ? {}
      : { durationMs: slot.summary.durationMs }),
    ...(slot.summary?.error === undefined ? {} : { error: slot.summary.error }),
    ...(slot.output ? { output: slot.output } : {}),
    ...(slot.details === undefined ? {} : { details: slot.details }),
  }));
}

export function toolProgress(item: ToolItem): ToolProgress {
  if (item.result || !item.slot || item.slot.status === "done") return "done";
  return item.slot.status === "sleeping" || item.slot.status === "waiting"
    ? "waiting"
    : "running";
}

const entries = (view: BranchView) =>
  view.items.flatMap((item) => (item.kind === "entry" ? [item.entry] : []));

/**
 * The branch's rows, oldest first. An assistant part's key is the entry before it and its position, so a committed
 * message replaces its streaming partial in place.
 */
export function toItems(view: BranchView | undefined): RenderItem[] {
  if (!view) return [];
  const results = new Map<string, { result: ToolResult; data: unknown }>();
  for (const entry of entries(view))
    for (const message of entry.model ?? [])
      if (message.role === "toolResult")
        results.set(message.toolCallId, { result: message, data: entry.data });
  const live = view.docs["pi.live"];
  const slots = new Map((live?.tools ?? []).map((s) => [s.callId, s]));
  const items: RenderItem[] = [];

  function assistant(message: AssistantMessage, base: string, entry?: Entry) {
    const final =
      entry && !message.content.some((part) => part.type === "toolCall")
        ? message.content.findLastIndex((part) => part.type === "text")
        : -1;
    const at = entry ? { entryId: entry.id } : {};
    message.content.forEach((part, index) => {
      const key = `${base}:${index}`;
      if (part.type === "text")
        items.push({
          kind: "text",
          key,
          ...at,
          text: part.text,
          ...(index === final ? { answer: true } : {}),
        });
      else if (part.type === "thinking")
        items.push({
          kind: "thinking",
          key,
          text: part.thinking,
          redacted: part.redacted ?? false,
          running: !entry && index === message.content.length - 1,
        });
      else {
        const done = results.get(part.id);
        const slot = slots.get(part.id);
        const nested = nestedCalls(part.id, live, done?.result);
        items.push({
          kind: "tool",
          key,
          ...at,
          call: part,
          ...(slot ? { slot } : {}),
          ...(done ? { result: done.result, data: done.data } : {}),
          ...(nested ? { nested } : {}),
        });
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
  for (const item of view.items) {
    if (item.kind === "earlier") {
      items.push({ kind: "earlier", key: "earlier" });
      continue;
    }
    if (item.kind === "gap") {
      items.push({ kind: "gap", key: `gap:${item.after}`, gap: item });
      continue;
    }
    const entry = item.entry;
    if (entry.kind === "pi.reset")
      items.push({
        kind: "marker",
        key: String(entry.id),
        label: "Conversation reset",
      });
    if (entry.kind === "pi.compaction")
      items.push({
        kind: "marker",
        key: String(entry.id),
        label: "Context compacted",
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
      else if (message.role === "assistant")
        assistant(message, `after:${previous}`, entry);
    }
    previous = String(entry.id);
  }
  const partial = live?.generation?.message;
  if (partial) assistant(partial, `after:${previous}`);
  return items;
}

/** Answers a later user message follows: Branch from here continues after them. */
export function withBranchPoints(items: readonly RenderItem[]): RenderItem[] {
  let followed = false;
  const marked = [...items];
  for (let index = marked.length - 1; index >= 0; index--) {
    const item = marked[index];
    if (item?.kind === "user") followed = true;
    else if (item?.kind === "text" && item.answer && followed)
      marked[index] = { ...item, branchable: true };
  }
  return marked;
}

/** The text parts of user content, for previews and copying. */
export const textOf = (content: UserContent) =>
  typeof content === "string"
    ? content
    : content
        .flatMap((part) => (part.type === "text" ? [part.text] : []))
        .join("");

/** Request IDs of the messages the branch placed (`alex.user` entries carry `{ requestId }`). */
export function placedRequests(view: BranchView | undefined): Set<string> {
  const ids = new Set<string>();
  for (const entry of view ? entries(view) : []) {
    const data = entry.data;
    if (
      entry.kind === "alex.user" &&
      typeof data === "object" &&
      data !== null &&
      "requestId" in data &&
      typeof data.requestId === "string"
    )
      ids.add(data.requestId);
  }
  return ids;
}

/** The inputs waiting behind the run, by submission. */
export const queued = (view: BranchView | undefined) =>
  (view?.docs["pi.inbox"]?.items ?? []).flatMap((item) =>
    item.mode === "write" ? [] : [item],
  );

export const isBusy = (view: BranchView | undefined) =>
  view?.docs["pi.live"]?.run !== undefined;
