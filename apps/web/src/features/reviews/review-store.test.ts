import { expect, it } from "vitest";
import { refusedReview } from "./review-store";

it("reopens a refused start with everything the owner chose", () => {
  const model = {
    model: { provider: "faux", modelId: "faux-1" },
    thinking: "high" as const,
  };
  expect(
    refusedReview(
      {
        parent: "p",
        target: { kind: "branch", base: "main", mergeBase: "a".repeat(40) },
        draft: {
          target: { kind: "branch", base: "main" },
          instructions: "Check naming",
          autoReport: true,
        },
      },
      model,
      "No commit a1b2c3d",
    ),
  ).toEqual({
    parent: "p",
    target: { kind: "branch", base: "main" },
    instructions: "Check naming",
    autoReport: true,
    model,
    error: "No commit a1b2c3d",
  });
});
