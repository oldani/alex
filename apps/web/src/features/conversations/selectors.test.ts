import { describe, expect, it } from "vitest";
import {
  fauxAssistantMessage,
  fauxThinking,
  fauxToolCall,
} from "@earendil-works/pi-ai/providers/faux";
import { ConversationTranscript } from "@/lib/conversation-transcript";
import { viewValidator, type View } from "./schemas";
import {
  contextUsage,
  failure,
  isBusy,
  queue,
  retry,
  runningTools,
  streaming,
  toItems,
  withBranchPoints,
  withOutgoing,
  type RenderItem,
} from "./selectors";
function view(value: unknown): View {
  if (!viewValidator.check(value))
    throw new Error(
      `Invalid fixture: ${JSON.stringify(viewValidator.errors(value))}`,
    );
  return value;
}
const usage = {
  input: 10,
  output: 2,
  cacheRead: 3,
  cacheWrite: 7,
  totalTokens: 22,
  cost: {
    input: 0.01,
    output: 0.02,
    cacheRead: 0.03,
    cacheWrite: 0.04,
    total: 0.1,
  },
};
describe("conversation selectors", () => {
  it("empty, run, partial, tools, queue, failures and retries", () => {
    expect(isBusy(undefined)).toBe(false);
    expect(queue(undefined)).toEqual([]);
    const partial = fauxAssistantMessage("Streaming");
    const value = view({
      conversation: { id: 1 },
      entries: [],
      docs: {
        "pi.live": {
          run: { taskId: 1, turns: 2 },
          generation: {
            message: partial,
            retry: { at: 100, error: "network" },
          },
          tools: [
            { callId: "call", name: "bash", status: "running", output: "tail" },
          ],
          runFailure: { reason: "model_error", detail: "failed" },
        },
        "pi.inbox": {
          items: [
            { id: 1, mode: "write" },
            { id: 2, mode: "steer", content: "steer" },
            { id: 3, mode: "followUp", content: "follow" },
          ],
        },
        "pi.usage": { models: { one: usage, two: usage } },
      },
    });
    const live = value.docs["pi.live"];
    expect(isBusy(live)).toBe(true);
    expect(streaming(live)).toEqual(partial);
    expect(runningTools(live)[0]?.output).toBe("tail");
    expect(queue(value.docs["pi.inbox"]).map((item) => item.mode)).toEqual([
      "steer",
      "followUp",
    ]);
    expect(failure(live)?.reason).toBe("model_error");
    expect(retry(live)?.at).toBe(100);
  });
  it("marks editable messages, answers, and the answers to branch from", () => {
    const transcript = new ConversationTranscript(async () => ({ items: [] }));
    const user = (id: number, content: string, kind = "alex.user") => ({
      id,
      conversationId: 1,
      kind,
      model: [{ role: "user", content, timestamp: 0 }],
    });
    const answer = (id: number, message: unknown) => ({
      id,
      conversationId: 1,
      kind: "pi.assistant",
      model: [message],
    });
    const value = view({
      conversation: { id: 1 },
      entries: [
        user(1, "first"),
        answer(
          2,
          fauxAssistantMessage(
            [fauxThinking("hmm"), fauxToolCall("bash", { command: "ls" })],
            { stopReason: "toolUse" },
          ),
        ),
        answer(3, fauxAssistantMessage("done")),
        user(4, "summary", "pi.compaction"),
        user(5, "second", "pi.user"),
        answer(6, fauxAssistantMessage("last")),
      ],
      docs: {
        "pi.live": { generation: { message: fauxAssistantMessage("…") } },
      },
    });
    const items = toItems({ ...transcript.merge(value), docs: value.docs });
    const flags = (list: RenderItem[]) =>
      list.flatMap((item) =>
        item.kind === "user"
          ? [`user ${item.entryId}${item.editable ? " editable" : ""}`]
          : item.kind === "assistantText"
            ? [
                `text ${item.entryId ?? "partial"}${item.answer ? " answer" : ""}${item.branchable ? " branchable" : ""}`,
              ]
            : [],
      );
    expect(flags(withBranchPoints(items))).toEqual([
      "user 1 editable",
      "text 3 answer branchable",
      "user 4",
      "user 5 editable",
      "text 6 answer",
      "text partial",
    ]);
    // A message being sent follows the last answer too.
    const outgoing = withOutgoing(items, [
      {
        item: { kind: "user", key: "outgoing:a", content: "next" },
        status: "sending",
      },
    ]);
    expect(flags(withBranchPoints(outgoing))).toContain(
      "text 6 answer branchable",
    );
  });
  it("pairs tool calls with live slots/results and preserves partial position keys", () => {
    const transcript = new ConversationTranscript(async () => ({ items: [] }));
    const message = fauxAssistantMessage(
      [
        fauxThinking("Consider this"),
        fauxToolCall("bash", { command: "pwd" }, { id: "call" }),
      ],
      { stopReason: "toolUse" },
    );
    const first = view({
      conversation: { id: 1 },
      entries: [
        {
          id: 1,
          conversationId: 1,
          kind: "pi.user",
          model: [{ role: "user", content: "hello", timestamp: 0 }],
        },
      ],
      docs: { "pi.live": { generation: { message } } },
    });
    const partial = toItems({ ...transcript.merge(first), docs: first.docs });
    const committed = view({
      ...first,
      entries: [
        ...first.entries,
        { id: 2, conversationId: 1, kind: "pi.assistant", model: [message] },
      ],
      docs: {
        "pi.live": {
          tools: [
            { callId: "call", name: "bash", status: "running", output: "live" },
          ],
        },
      },
    });
    const running = toItems({
      ...transcript.merge(committed),
      docs: committed.docs,
    });
    expect(running.map((item) => item.key)).toEqual(
      partial.map((item) => item.key),
    );
    expect(running.find((item) => item.kind === "toolCall")).toMatchObject({
      slot: { output: "live" },
    });
    const result = view({
      ...committed,
      entries: [
        ...committed.entries,
        {
          id: 3,
          conversationId: 1,
          kind: "pi.tool-result",
          data: { diagnostics: [] },
          model: [
            {
              role: "toolResult",
              toolCallId: "call",
              toolName: "bash",
              content: [{ type: "text", text: "/work" }],
              isError: false,
              timestamp: 0,
            },
          ],
        },
      ],
      docs: {},
    });
    expect(
      toItems({ ...transcript.merge(result), docs: result.docs }).find(
        (item) => item.kind === "toolCall",
      ),
    ).toMatchObject({ result: { toolCallId: "call" } });
  });
  it("uses last assistant input/cache usage and emits paging/reset/error markers", () => {
    const message = {
      ...fauxAssistantMessage("Oops", {
        stopReason: "error",
        errorMessage: "Failed",
      }),
      usage,
    };
    const value = view({
      conversation: { id: 1 },
      entries: [
        { id: 2, conversationId: 1, kind: "pi.reset" },
        { id: 3, conversationId: 1, kind: "pi.compaction" },
        { id: 4, conversationId: 1, kind: "pi.assistant", model: [message] },
      ],
      before: 1,
      docs: {},
    });
    expect(contextUsage(value.entries, { contextWindow: 100 })).toEqual({
      tokens: 20,
      percent: 20,
    });
    const transcript = new ConversationTranscript(async () => ({ items: [] }));
    expect(
      toItems({ ...transcript.merge(value), docs: value.docs }).map(
        (item) => item.kind,
      ),
    ).toEqual(["loadEarlier", "reset", "compaction", "assistantText", "error"]);
    expect(contextUsage([])).toEqual({ tokens: 0, percent: 0 });
  });
  it("keeps live codemode views with raw invalid arguments", () => {
    const argumentsValue = 123;
    const value = view({
      conversation: { id: 1 },
      entries: [
        {
          id: 1,
          conversationId: 1,
          kind: "pi.assistant",
          model: [
            fauxAssistantMessage(
              fauxToolCall(
                "codemode",
                { code: "await tools.read(123)" },
                { id: "cm" },
              ),
              { stopReason: "toolUse" },
            ),
          ],
        },
      ],
      docs: {
        "pi.live": {
          tools: [{ callId: "cm", name: "codemode", status: "running" }],
          nestedTools: [
            {
              callId: "cm/c1",
              parentCallId: "cm",
              parentTaskId: 2,
              taskId: 3,
              name: "read",
              arguments: argumentsValue,
              status: "done",
              summary: { isError: true, error: "Invalid arguments" },
            },
            {
              callId: "cm/c2",
              parentCallId: "cm",
              parentTaskId: 2,
              taskId: 4,
              name: "bash",
              arguments: { command: "sleep 10" },
              status: "running",
            },
          ],
        },
      },
    });
    const transcript = new ConversationTranscript(async () => ({
      items: [],
    }));
    expect(
      toItems({ ...transcript.merge(value), docs: value.docs }),
    ).toMatchObject([
      {
        kind: "toolCall",
        nested: [
          {
            args: JSON.stringify(argumentsValue),
            status: "error",
            error: "Invalid arguments",
          },
          { name: "bash", status: "running" },
        ],
      },
    ]);
  });
  it("lists a codemode call's nested calls live, then from its result", () => {
    const transcript = new ConversationTranscript(async () => ({ items: [] }));
    const message = fauxAssistantMessage(
      fauxToolCall("codemode", { code: "await tools.read({})" }, { id: "cm" }),
      { stopReason: "toolUse" },
    );
    const entries = [
      { id: 1, conversationId: 1, kind: "pi.assistant", model: [message] },
    ];
    const nested = (slot: object) => ({
      parentTaskId: 2,
      taskId: 3,
      name: "read",
      arguments: { path: "a.txt" },
      ...slot,
    });
    const running = view({
      conversation: { id: 1 },
      entries,
      docs: {
        "pi.live": {
          tools: [{ callId: "cm", name: "codemode", status: "running" }],
          nestedTools: [
            nested({
              callId: "cm/c1",
              parentCallId: "cm",
              status: "done",
              summary: { isError: true, durationMs: 4, error: "Missing" },
            }),
            nested({
              callId: "cm/c2",
              parentCallId: "cm",
              status: "running",
              output: "partial",
            }),
            nested({
              callId: "cm/c3",
              parentCallId: "cm",
              status: "sleeping",
            }),
            nested({
              callId: "cm/c4",
              parentCallId: "cm",
              status: "waiting",
            }),
            nested({
              callId: "other/c1",
              parentCallId: "other",
              status: "running",
            }),
          ],
        },
      },
    });
    expect(
      toItems({ ...transcript.merge(running), docs: running.docs }).find(
        (item) => item.kind === "toolCall",
      ),
    ).toMatchObject({
      nested: [
        {
          key: "cm/c1",
          args: '{"path":"a.txt"}',
          status: "error",
          durationMs: 4,
          error: "Missing",
        },
        { key: "cm/c2", status: "running", output: "partial" },
        { key: "cm/c3", status: "waiting" },
        { key: "cm/c4", status: "waiting" },
      ],
    });
    const done = view({
      conversation: { id: 1 },
      entries: [
        ...entries,
        {
          id: 2,
          conversationId: 1,
          kind: "pi.tool-result",
          model: [
            {
              role: "toolResult",
              toolCallId: "cm",
              toolName: "codemode",
              content: [{ type: "text", text: "ok" }],
              details: {
                calls: [
                  { id: 1, name: "read", args: "{}", status: "cancelled" },
                ],
              },
              isError: false,
              timestamp: 0,
            },
          ],
        },
      ],
      docs: {},
    });
    const [item] = toItems({ ...transcript.merge(done), docs: done.docs });
    expect(item).toMatchObject({
      nested: [{ key: "1", name: "read", status: "cancelled" }],
    });
  });
});
