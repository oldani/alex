import type {
  AssistantMessage,
  ToolCall,
  ToolResultMessage,
  UserMessage,
} from "@earendil-works/pi-ai";
import type {
  EntryRecord,
  ToolSlot,
  TranscriptItem,
} from "@earendil-works/pi-durable";
import type { ModelInfo } from "@alex/protocol";
import type { View, Transcript } from "./schemas";

type DocsView = Pick<View, "docs">;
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
export const isBusy = (view?: DocsView) =>
  view?.docs["pi.live"]?.run !== undefined;
export const streaming = (view?: DocsView) =>
  view?.docs["pi.live"]?.generation?.message;
export const runningTools = (view?: DocsView) =>
  view?.docs["pi.live"]?.tools ?? [];
export const queue = (view?: DocsView) =>
  (view?.docs["pi.inbox"]?.items ?? []).filter((item) => item.mode !== "write");
export const failure = (view?: DocsView) => view?.docs["pi.live"]?.runFailure;
export const retry = (view?: DocsView) =>
  view?.docs["pi.live"]?.generation?.retry;
export function usageTotals(view?: DocsView) {
  return Object.values(view?.docs["pi.usage"]?.models ?? {}).reduce(
    (total, usage) => ({
      tokens: total.tokens + usage.totalTokens,
      cost: total.cost + usage.cost.total,
    }),
    { tokens: 0, cost: 0 },
  );
}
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

type Base = { key: string };
export type RenderItem =
  | (Base & { kind: "user"; content: UserMessage["content"] })
  | (Base & { kind: "assistantText"; text: string })
  | (Base & { kind: "thinking"; text: string; redacted: boolean })
  | (Base & {
      kind: "toolCall";
      call: ToolCall;
      slot?: ToolSlot;
      result?: ToolResultMessage;
      data?: EntryRecord["data"];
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
  function assistant(message: AssistantMessage, base: string) {
    message.content.forEach((part, index) => {
      const key = `${base}:${index}`;
      switch (part.type) {
        case "text":
          items.push({ kind: "assistantText", key, text: part.text });
          break;
        case "thinking":
          items.push({
            kind: "thinking",
            key,
            text: part.thinking,
            redacted: part.redacted ?? false,
          });
          break;
        case "toolCall": {
          const result = results.get(part.id);
          const slot = slots.get(part.id);
          items.push({
            kind: "toolCall",
            key,
            call: part,
            ...(slot ? { slot } : {}),
            ...(result ? { result: result.message, data: result.data } : {}),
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
          content: message.content,
        });
      if (message.role === "assistant") assistant(message, `after:${previous}`);
    }
    previous = String(entry.id);
  }
  const partial = live?.generation;
  if (partial?.message) assistant(partial.message, `after:${previous}`);
  return items;
}
