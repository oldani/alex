import { describe, expect, it } from "vitest";
import type {
  AssistantMessage,
  BranchView,
  Entry,
} from "@/data/conversation-view";
import { toItems, withBranchPoints } from "./transcript";

const user = (id: number, text: string): Entry => ({
  id,
  conversationId: 1,
  kind: "alex.user",
  model: [{ role: "user", content: text, timestamp: 0 }],
});
const answer = (id: number, content: unknown[]): Entry =>
  ({
    id,
    conversationId: 1,
    kind: "pi.assistant",
    model: [{ role: "assistant", content, stopReason: "stop", timestamp: 0 }],
  }) as Entry;

function view(entries: Entry[], live?: BranchView["docs"]["pi.live"]) {
  return {
    branch: 1,
    newest: entries.at(-1)?.id,
    items: entries.map((entry) => ({ kind: "entry" as const, entry })),
    docs: live ? { "pi.live": live } : {},
  } satisfies BranchView;
}

describe("toItems", () => {
  it("replaces a streaming answer in place once it commits, and pairs tool calls with results", () => {
    const call = {
      type: "toolCall",
      id: "c1",
      name: "bash",
      arguments: { command: "ls" },
    };
    const streaming = toItems(
      view([user(1, "Hi")], {
        generation: {
          message: {
            role: "assistant",
            content: [{ type: "text", text: "Hel" }],
            stopReason: "pending",
            timestamp: 0,
          },
        },
      }),
    );
    const committed = toItems(
      view([
        user(1, "Hi"),
        answer(2, [call]),
        {
          id: 3,
          conversationId: 1,
          kind: "pi.tool",
          model: [
            {
              role: "toolResult",
              toolCallId: "c1",
              toolName: "bash",
              content: [{ type: "text", text: "a.txt" }],
              isError: false,
              timestamp: 0,
            },
          ],
        },
        answer(4, [{ type: "text", text: "Hello" }]),
      ]),
    );
    expect(streaming.at(-1)).toMatchObject({ key: "after:1:0", text: "Hel" });
    expect(committed[1]).toMatchObject({
      kind: "tool",
      key: "after:1:0",
      result: { content: [{ text: "a.txt" }] },
    });
    expect(committed.at(-1)).toMatchObject({ kind: "text", answer: true });
  });

  it("marks only the current streaming thinking block as running", () => {
    const thinking = {
      type: "thinking",
      thinking: "Checking",
    } satisfies AssistantMessage["content"][number];
    const text = {
      type: "text",
      text: "Hello",
    } satisfies AssistantMessage["content"][number];
    const input = user(1, "Hi");
    const streaming = (content: AssistantMessage["content"]) =>
      toItems(
        view([input], {
          generation: {
            message: {
              role: "assistant",
              content,
              stopReason: "pending",
              timestamp: 0,
            },
          },
        }),
      ).filter((item) => item.kind === "thinking");
    expect(streaming([thinking, thinking]).map((item) => item.running)).toEqual(
      [false, true],
    );
    expect(streaming([thinking, text])[0]).toMatchObject({
      key: "after:1:0",
      running: false,
    });
    expect(toItems(view([input, answer(2, [thinking])]))[1]).toMatchObject({
      key: "after:1:0",
      running: false,
    });
  });

  it("offers Branch from here only on answers a later message follows", () => {
    const items = withBranchPoints(
      toItems(
        view([
          user(1, "One"),
          answer(2, [{ type: "text", text: "First" }]),
          user(3, "Two"),
          answer(4, [{ type: "text", text: "Second" }]),
        ]),
      ),
    );
    const answers = items.filter((item) => item.kind === "text");
    expect(answers.map((item) => item.branchable ?? false)).toEqual([
      true,
      false,
    ]);
  });
});
