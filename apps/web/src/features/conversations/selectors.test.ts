import { describe, expect, it } from "vitest";
import {
  fauxAssistantMessage,
  fauxThinking,
  fauxToolCall,
} from "@earendil-works/pi-ai/providers/faux";
import { ConversationTranscript } from "@/lib/conversation-transcript";
import { viewValidator, entriesValidator, type View } from "./schemas";
import {
  contextUsage,
  failure,
  isBusy,
  queue,
  retry,
  runningTools,
  streaming,
  toItems,
  usageTotals,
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
  it("empty, run, partial, tools, queue, failures, retries and totals", () => {
    expect(isBusy(undefined)).toBe(false);
    expect(queue(undefined)).toEqual([]);
    expect(usageTotals(undefined)).toEqual({ tokens: 0, cost: 0 });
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
    expect(usageTotals(value.docs["pi.usage"])).toEqual({
      tokens: 44,
      cost: 0.2,
    });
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
  it("rejects malformed server messages at the boundary", () => {
    expect(
      viewValidator.check({ conversation: { id: -1 }, entries: [], docs: {} }),
    ).toBe(false);
    expect(
      entriesValidator.check({
        items: [
          {
            id: 1,
            conversationId: 1,
            kind: "pi.user",
            model: [{ role: "user", content: 3, timestamp: 0 }],
          },
        ],
      }),
    ).toBe(false);
  });
  it("validates the tool duration consumed by the compact summary", () => {
    const result = {
      role: "toolResult",
      toolCallId: "cm",
      toolName: "codemode",
      content: [],
      isError: false,
      timestamp: 0,
      durationMs: 1200,
    };
    const page = (model: object) => ({
      items: [
        { id: 1, conversationId: 1, kind: "pi.tool-result", model: [model] },
      ],
    });
    expect(entriesValidator.check(page(result))).toBe(true);
    expect(
      entriesValidator.check(page({ ...result, durationMs: "slow" })),
    ).toBe(false);
  });
  it.each([123, "not an object", [], null])(
    "keeps live codemode views with raw invalid arguments: %j",
    (argumentsValue) => {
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
    },
  );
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
