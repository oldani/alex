import { describe, expect, it } from "vitest";
import { createQueryCache } from "./folder";

describe("createQueryCache", () => {
  it("keeps an unchanged answer's object across revisions, and asks again after a failure", async () => {
    const cached = createQueryCache();
    let calls = 0;
    const answers: unknown[] = [
      { text: "a" },
      { text: "a" },
      { text: "b" },
      new Error("gone"),
      { text: "b" },
    ];
    const load = async () => {
      const answer = answers[calls++];
      if (answer instanceof Error) throw answer;
      return answer;
    };

    const first = await cached("diff:x", 1, load);
    expect(await cached("diff:x", 1, load)).toBe(first);
    expect(calls).toBe(1);
    // A refresh that changed nothing here: the same object.
    expect(await cached("diff:x", 2, load)).toBe(first);
    const changed = await cached("diff:x", 3, load);
    expect(changed).toEqual({ text: "b" });
    expect(changed).not.toBe(first);

    await expect(cached("diff:x", 4, load)).rejects.toThrow("gone");
    // A failed read isn't kept: the same revision asks again.
    expect(await cached("diff:x", 4, load)).toEqual({ text: "b" });
    expect(calls).toBe(5);
  });
});
