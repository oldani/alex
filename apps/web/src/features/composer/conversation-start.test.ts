import { describe, expect, it } from "vitest";
import { ConversationStarts, type Start } from "./conversation-start";

const start = (id: string): Start => ({
  id,
  projectId: null,
  worktree: null,
  model: { provider: "faux", modelId: "faux-1" },
  thinking: "off",
  message: {
    id: `request-${id}`,
    text: `text ${id}`,
    whenBusy: "steer",
    item: { kind: "user", key: `outgoing:${id}`, content: `text ${id}` },
  },
});
const wait = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

describe("conversation starts", () => {
  it("waits for a connection, then retries a lost create with the same ID and request ID", async () => {
    const starts = new ConversationStarts({ retryDelay: () => 1 });
    starts.add({ ...start("a"), worktree: { base: "main", branch: "alex/a" } });
    expect(starts.find("a")?.id).toBe("a");
    const tries: string[] = [];
    starts.connect({
      create: async (value) => {
        tries.push(`${value.id}/${value.message.id}/${value.worktree?.branch}`);
        if (tries.length === 1) throw new Error("connection lost");
        return { submissionId: "1" };
      },
      refused: () => false,
      restore: () => {},
    });
    await wait();
    expect(tries).toEqual(["a/request-a/alex/a", "a/request-a/alex/a"]);
    expect(starts.snapshot()).toEqual([]);
  });

  it("gives a refused create back", async () => {
    const starts = new ConversationStarts({ retryDelay: () => 1 });
    const restored: string[] = [];
    starts.connect({
      create: async () => {
        throw new Error("refused");
      },
      refused: () => true,
      restore: (value) => restored.push(value.message.text),
    });
    starts.add(start("a"));
    await wait();
    expect(restored).toEqual(["text a"]);
    expect(starts.find("a")).toBeUndefined();
  });
});
