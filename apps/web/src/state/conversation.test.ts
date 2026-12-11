import type { ConversationId } from "@alex/app/v1";
import { createRoot, flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { PluginError } from "@earendil-works/chord";
import type { AppData } from "@/data/app-data";
import { MAX_MESSAGE } from "./comments";
import {
  createConversationMemory,
  createConversationState,
} from "./conversation";

/** An object whose members the test didn't give read as empty accessors. */
const stub = <T extends object>(given: Partial<T> = {}): T =>
  new Proxy(given, {
    get: (target, key) =>
      key in target ? target[key as keyof typeof target] : () => undefined,
  }) as T;

/** Data whose conversations are live, with `send` and `stop` answered by the test. */
function fakeData(answers: {
  send?: (id: string) => Promise<{ submissionId: string }>;
  stop?: (id: string) => Promise<{ restored: string[] }>;
}) {
  const hook = (() => stub()) as never;
  return stub<AppData>({
    connection: () => ({ kind: "connected" }),
    chat: stub<AppData["chat"]>({
      useConversation: (id: string) =>
        stub<ReturnType<AppData["chat"]["useConversation"]>>({
          // Spread into the conversation's state: every member it reads is given.
          status: () => "live",
          meta: () => undefined,
          draft: () => undefined,
          comments: () => undefined,
          stats: () => undefined,
          branches: () => undefined,
          branch: {
            load: (() => undefined) as never,
            view: () => undefined,
            contextTokens: () => undefined,
            context: undefined as never,
            unreadable: () => false,
            error: () => "",
          },
          send: () => answers.send?.(id) ?? new Promise(() => {}),
          stop: () => answers.stop?.(id) ?? Promise.resolve({ restored: [] }),
          saveDraft: async () => null,
        }),
    }),
    conversations: stub<AppData["conversations"]>({ useRow: hook }),
    artifacts: stub<AppData["artifacts"]>({ useArtifacts: hook }),
    reviews: stub<AppData["reviews"]>({ useReview: hook, useReviews: hook }),
    checkout: stub<AppData["checkout"]>({ useFiles: hook }),
    resources: stub<AppData["resources"]>(),
    providers: stub<AppData["providers"]>(),
    settings: stub<AppData["settings"]>(),
    worktrees: stub<AppData["worktrees"]>(),
    projects: stub<AppData["projects"]>(),
  });
}

/** Opens a conversation's state in its own root, as the layout does; `dispose` is the owner leaving it. */
const opener =
  (data: AppData, memory: ReturnType<typeof createConversationMemory>) =>
  (id: ConversationId) =>
    createRoot((dispose) => ({
      state: createConversationState({
        data,
        memory,
        toaster: (() => {}) as never,
        id,
      }),
      dispose,
    }));

describe("conversation state", () => {
  it("gives a message refused after a switch back to its own conversation", async () => {
    let refuse: (error: unknown) => void = () => {};
    const data = fakeData({
      send: (id) =>
        new Promise((_, reject) => {
          if (id === "a") refuse = reject;
        }),
    });
    const memory = createConversationMemory();
    const open = opener(data, memory);

    const a = open("a" as ConversationId);
    flush();
    a.state.setText("Hello");
    a.state.send("Hello", "steer");
    flush();
    await Promise.resolve();
    // The owner switches to b while a's message is on its way.
    a.dispose();
    const b = open("b" as ConversationId);
    flush();
    b.state.setText("Typing in b");
    flush();

    refuse(new PluginError("model_unavailable", "Pick another model."));
    await new Promise((resolve) => setTimeout(resolve, 0));
    flush();

    expect(memory.conversation("a").text()).toBe("Hello");
    expect(memory.conversation("a").error()).toBe("Pick another model.");
    expect(b.state.text()).toBe("Typing in b");
    expect(b.state.error()).toBe("");
    b.dispose();
  });

  it("puts Stop's restored messages back in the composer even when the owner left before it answered", async () => {
    let answer: (value: { restored: string[] }) => void = () => {};
    const data = fakeData({
      stop: () => new Promise((resolve) => (answer = resolve)),
    });
    const memory = createConversationMemory();
    const open = opener(data, memory);

    const a = open("a" as ConversationId);
    flush();
    const stopping = a.state.stop();
    // The owner leaves while the worker withdraws the queued message.
    a.dispose();
    const b = open("b" as ConversationId);
    flush();
    answer({ restored: ["Queued follow-up"] });
    await stopping;
    flush();
    b.dispose();

    const back = open("a" as ConversationId);
    flush();
    expect(back.state.text()).toBe("Queued follow-up");
    back.dispose();
  });

  it("keeps a message over the server's limit in the composer and says how much to cut", async () => {
    let sent = 0;
    const data = fakeData({
      send: () => {
        sent += 1;
        return new Promise(() => {});
      },
    });
    const open = opener(data, createConversationMemory());
    const a = open("a" as ConversationId);
    flush();
    const long = "x".repeat(MAX_MESSAGE + 5);
    a.state.setText(long);
    flush();
    await a.state.sendWithComments(long, "steer");
    flush();
    expect(a.state.text()).toBe(long);
    expect(a.state.error()).toBe(
      "This message is 5 characters too long. Shorten it, or attach the text as a file.",
    );
    expect(sent).toBe(0);
    a.dispose();
  });
});
