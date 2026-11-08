import { afterEach, expect, it, vi } from "vitest";
import { createConversation, submit } from "./api";
afterEach(() => vi.unstubAllGlobals());
it("reuses request IDs after a transport failure and creates a fresh ID for each action", async () => {
  const ids: string[] = [];
  let calls = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, options: RequestInit) => {
      ids.push(JSON.parse(String(options.body)).requestId);
      if (++calls === 1) throw new TypeError("Connection dropped");
      return Response.json({ conversationId: String(calls) });
    }),
  );
  const body = {
    projectId: null,
    model: { provider: "faux", modelId: "one" },
    thinking: "medium" as const,
    content: "Hello",
  };
  expect(await createConversation(body)).toEqual({ conversationId: "2" });
  await createConversation(body);
  expect(ids[0]).toBe(ids[1]);
  expect(ids[2]).not.toBe(ids[1]);
});
it("rejects malformed mutation replies", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ submissionId: "not-a-durable-id" })),
  );
  await expect(submit("1", { content: "Hi", mode: "steer" })).rejects.toThrow(
    "Invalid submission",
  );
});
