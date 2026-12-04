import type { ReviewComment } from "@plugins/chat/contract";
import { describe, expect, it } from "vitest";
import {
  anchor,
  commentsMessage,
  prepareMessage,
  splitComments,
} from "./comments";

const comment = (over: Partial<ReviewComment>): ReviewComment => ({
  id: "0190f0f0-0000-7000-8000-000000000001",
  path: "src/a.ts",
  view: "file",
  stage: null,
  commit: null,
  side: "additions",
  start: 2,
  end: 2,
  quote: "const b = 2;",
  text: "Why 2?",
  createdAt: 0,
  ...over,
});

describe("review comments", () => {
  it("follow their lines when lines above change, and fold back into the comments they were sent as", async () => {
    expect(anchor(comment({}), "// new\nconst a = 1;\nconst b = 2;")).toEqual({
      start: 3,
      end: 3,
    });
    expect(anchor(comment({}), "const a = 1;")).toBeNull();
    const sent = commentsMessage("Have a look", [comment({})], new Set());
    expect(splitComments(sent)).toEqual({
      before: "Have a look",
      comments: [
        {
          location: "src/a.ts:2",
          place: "file",
          quote: "const b = 2;",
          note: "Why 2?",
        },
      ],
    });
    // Not what the composer writes for these comments: shown as plain text.
    expect(splitComments(sent.replace("```ts", "```"))).toBeNull();
    // Every send, new conversation or not, marks the comments whose lines are gone.
    const folder = {
      read: async () => ({ kind: "text" as const, text: "const a = 1;" }),
      diff: async () => {
        throw new Error("unused");
      },
    } as never;
    const prepared = await prepareMessage("Have a look", [comment({})], folder);
    expect(
      prepared.ok && splitComments(prepared.content)?.comments[0]?.place,
    ).toBe("file, outdated");
  });
});
