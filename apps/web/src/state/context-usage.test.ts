import { describe, expect, it } from "vitest";
import { contextUsage } from "./context-usage";

describe("contextUsage", () => {
  it("counts down to compaction, or to the window when compaction is off", () => {
    expect(contextUsage(148_200, 200_000, true)).toMatchObject({
      level: "ok",
      remaining: 35_416,
      until: "compaction",
    });
    expect(contextUsage(170_000, 200_000, true).level).toBe("warn");
    expect(contextUsage(184_000, 200_000, true)).toMatchObject({
      level: "full",
      remaining: 0,
    });
    expect(contextUsage(184_000, 200_000, false)).toMatchObject({
      level: "warn",
      remaining: 16_000,
      until: "limit",
    });
  });
});
