import {
  arr,
  bool,
  compile,
  int,
  lit,
  map,
  nullable,
  num,
  obj as closedObject,
  oneOf,
  opt,
  str,
  union,
  unknown,
  type Schema,
  type Static,
} from "@earendil-works/pi-schema";
import type {
  AlexConversationDoc,
  ConversationSummary,
  Equals,
} from "@alex/protocol";
import type { JsonValue } from "@earendil-works/chord/json";
import type {
  ConversationView,
  EntryRecord,
  TranscriptView,
} from "@earendil-works/pi-durable";
import { thinkingSchema } from "../../../../backend/plugins/providers/contract";

// Durable owns these evolving documents; validate consumed fields while retaining unknown fields.
const obj: typeof closedObject = (properties, options) =>
  closedObject(properties, { ...options, open: true });
const model = closedObject({ provider: str(), modelId: str() });
const summaryFields = {
  id: str(),
  title: str(),
  projectId: nullable(str()),
  status: oneOf(["working", "waiting", "settled"] as const),
  createdAt: num(),
  updatedAt: num(),
};
const summary = closedObject(summaryFields);
true satisfies Equals<Static<typeof summary>, ConversationSummary>;
export const summariesValidator = compile(arr(summary));
const alexDoc = closedObject({
  title: str(),
  titleSource: oneOf(["auto", "user"]),
  projectId: nullable(str()),
  scratch: bool(),
  settled: bool(),
  deletedAt: nullable(num()),
  createdAt: num(),
  requestId: opt(str()),
  titleAttempted: opt(bool()),
});
true satisfies Equals<Static<typeof alexDoc>, AlexConversationDoc>;
const id = int({ minimum: 1 });
// The transport JSON parser already guarantees JSON values (never functions/undefined).
const json = unknown() as Schema<JsonValue>;
const text = obj({ type: lit("text"), text: str() });
const image = obj({ type: lit("image"), data: str(), mimeType: str() });
const userContent = union([str(), arr(union([text, image]))]);
const thinking = obj({
  type: lit("thinking"),
  thinking: str(),
  redacted: opt(bool()),
});
const call = obj({
  type: lit("toolCall"),
  id: str(),
  name: str(),
  arguments: map(json),
});
const usage = obj({
  input: num(),
  output: num(),
  cacheRead: num(),
  cacheWrite: num(),
  totalTokens: num(),
  cost: obj({
    input: num(),
    output: num(),
    cacheRead: num(),
    cacheWrite: num(),
    total: num(),
  }),
});
const assistant = obj({
  role: lit("assistant"),
  api: str(),
  provider: str(),
  model: str(),
  content: arr(union([text, thinking, call])),
  usage,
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
  data: opt(unknown()),
});
const diagnostic = obj({
  code: str(),
  severity: oneOf(["info", "warn", "error"]),
  message: str(),
});
const slotFields = {
  callId: str(),
  name: str(),
  status: oneOf(["pending", "running", "done"]),
  output: opt(str()),
  details: opt(json),
  diagnostics: opt(arr(diagnostic)),
};
const slot = obj(slotFields);
const nestedSlot = obj({
  ...slotFields,
  parentCallId: str(),
  // Durable publishes raw arguments before tool validation, including non-objects.
  arguments: json,
  summary: opt(
    obj({
      isError: bool(),
      durationMs: opt(num()),
      error: opt(str()),
    }),
  ),
});
/** `details` of a codemode result: the script's tool calls (durable's `CodemodeToolDetails`). */
export const codemodeDetailsValidator = compile(
  obj({
    calls: arr(
      obj({
        id: num(),
        name: str(),
        args: str(),
        status: oneOf(["running", "ok", "error", "cancelled"]),
        durationMs: opt(num()),
        error: opt(str()),
      }),
    ),
    fullOutputPath: opt(str()),
  }),
);
const live = obj({
  run: opt(obj({ taskId: id, turns: num() })),
  generation: opt(
    obj({
      message: opt(assistant),
      retry: opt(obj({ at: num(), error: str() })),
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
  // Mounted by Alex's backend next to durable's built-in documents.
  "alex.conversation": opt(alexDoc),
  "pi.live": opt(live),
  "pi.inbox": opt(inbox),
  "pi.usage": opt(obj({ models: map(usage) })),
  "pi.agent": opt(
    obj({ model: opt(model), thinkingLevel: opt(thinkingSchema) }),
  ),
});
export type View = ConversationView & {
  docs: Static<typeof docs>;
};
export type Transcript = Omit<TranscriptView, "docs"> & Pick<View, "docs">;
// Numeric brands have no public decoder in durable 1.5.0. These schemas validate
// the IDs and the message/document fields the browser consumes; extra server fields pass through.
const viewSchema = obj({
  conversation: obj({ id }),
  entries: arr(entry),
  before: opt(id),
  docs,
}) as unknown as Schema<View>;
export const viewValidator = compile(viewSchema);
export const entriesValidator = compile(
  obj({ items: arr(entry), next: opt(str()) }) as unknown as Schema<{
    items: EntryRecord[];
    next?: string;
  }>,
);
