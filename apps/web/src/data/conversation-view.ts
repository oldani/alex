import type { JsonValue } from "@earendil-works/chord/json";
import type { TranscriptItem } from "@earendil-works/pi-durable";
import {
  arr,
  bool,
  compile,
  int,
  lit,
  map,
  num,
  obj as closed,
  oneOf,
  opt,
  str,
  union,
  unknown,
  type Schema,
  type Static,
} from "@earendil-works/pi-schema";
import { thinkingSchema } from "@plugins/providers/contract";

// Durable owns these documents and adds fields over time: check the fields the page reads, keep the rest.
const obj: typeof closed = (properties, options) =>
  closed(properties, { ...options, open: true });
const json = unknown() as Schema<JsonValue>;
const id = int({ minimum: 1 });

const text = obj({ type: lit("text"), text: str() });
const image = obj({ type: lit("image"), data: str(), mimeType: str() });
const userContent = union([str(), arr(union([text, image]))]);
const thinking = obj({
  type: lit("thinking"),
  thinking: str(),
  redacted: opt(bool()),
});
const toolCall = obj({
  type: lit("toolCall"),
  id: str(),
  name: str(),
  arguments: map(json),
});
const assistant = obj({
  role: lit("assistant"),
  content: arr(union([text, thinking, toolCall])),
  stopReason: oneOf([
    "pending",
    "stop",
    "length",
    "toolUse",
    "error",
    "aborted",
    "deferred",
  ]),
  errorMessage: opt(str()),
  timestamp: num(),
});
const toolResult = obj({
  role: lit("toolResult"),
  toolCallId: str(),
  toolName: str(),
  content: arr(union([text, image])),
  details: opt(json),
  isError: bool(),
  timestamp: num(),
  durationMs: opt(num()),
});
const message = union([
  obj({ role: lit("user"), content: userContent, timestamp: num() }),
  assistant,
  toolResult,
  obj({ role: lit("system"), content: str(), timestamp: num() }),
]);
const entry = obj({
  id,
  conversationId: id,
  kind: str(),
  model: opt(arr(message)),
  data: opt(json),
  head: opt(id),
});
const diagnostic = obj({
  code: str(),
  severity: oneOf(["info", "warn", "error"]),
  message: str(),
});
const slotFields = {
  callId: str(),
  name: str(),
  status: oneOf(["pending", "running", "sleeping", "waiting", "done"]),
  output: opt(str()),
  details: opt(json),
  diagnostics: opt(arr(diagnostic)),
};
const slot = obj(slotFields);
const nestedSlot = obj({
  ...slotFields,
  parentCallId: str(),
  // Durable publishes the raw arguments before the tool validates them, so they may not be an object.
  arguments: json,
  summary: opt(
    obj({ isError: bool(), durationMs: opt(num()), error: opt(str()) }),
  ),
});
const live = obj({
  run: opt(obj({ taskId: id, turns: num() })),
  generation: opt(
    obj({
      message: opt(assistant),
      // Durable's backoff: scheduled `from`, due `at`.
      retry: opt(obj({ from: num(), at: num(), error: str() })),
    }),
  ),
  tools: opt(arr(slot)),
  nestedTools: opt(arr(nestedSlot)),
  runFailure: opt(
    obj({
      reason: oneOf([
        "model_error",
        "no_model",
        "aborted",
        "reset",
        "faulted",
        "orphaned",
        "interrupted",
        "restart_limit",
        "nothing_to_answer",
        "turn_limit",
      ]),
      detail: opt(str()),
    }),
  ),
});
const inbox = obj({
  items: arr(
    union([
      obj({ id, mode: oneOf(["steer", "followUp"]), content: userContent }),
      obj({ id, mode: lit("write") }),
    ]),
  ),
});
const docs = obj({
  "pi.live": opt(live),
  "pi.inbox": opt(inbox),
  "pi.agent": opt(
    obj({
      model: opt(closed({ provider: str(), modelId: str() })),
      thinkingLevel: opt(thinkingSchema),
    }),
  ),
});
const view = obj({
  conversation: obj({ id }),
  entries: arr(entry),
  before: opt(id),
  docs,
});

/** What the page says when Alex sends a conversation it can't read. */
export const UNREADABLE =
  "Alex sent a conversation this page can't read. Reload it.";

/** One window of a branch's transcript, as the worker publishes it. */
export const viewValidator = compile(view);
export const entriesValidator = compile(
  obj({ items: arr(entry), next: opt(str()) }),
);

/** `details` of a codemode result: the calls its script made. Plugins' hooks may add each call's own `details`. */
export const codemodeDetails = compile(
  obj({
    calls: arr(
      obj({
        id: num(),
        name: str(),
        args: str(),
        status: oneOf(["running", "ok", "error", "cancelled"]),
        durationMs: opt(num()),
        error: opt(str()),
        details: opt(json),
      }),
    ),
    fullOutputPath: opt(str()),
  }),
);

export type Entry = Static<typeof entry>;
export type Message = Static<typeof message>;
export type UserContent = Static<typeof userContent>;
export type AssistantMessage = Static<typeof assistant>;
export type ToolCall = Static<typeof toolCall>;
export type ToolResult = Static<typeof toolResult>;
export type Docs = Static<typeof docs>;
export type Live = NonNullable<Docs["pi.live"]>;
export type ToolSlot = Static<typeof slot>;
export type NestedSlot = Static<typeof nestedSlot>;
export type Inbox = NonNullable<Docs["pi.inbox"]>;
export type RunFailure = NonNullable<Live["runFailure"]>;
export type Diagnostic = Static<typeof diagnostic>;

/** Transcript items over validated entries. */
export type Item =
  | { kind: "entry"; entry: Entry }
  | Exclude<TranscriptItem, { kind: "entry" }>;
export type Gap = Extract<TranscriptItem, { kind: "gap" }>;

/** What a branch shows: every entry the page holds of it, with paging markers, and its live documents. */
export type BranchView = {
  /** The branch: Durable's conversation ID. */
  branch: number;
  items: readonly Item[];
  docs: Docs;
  /** The newest entry, to mark the conversation read through it. */
  newest: number | undefined;
};
