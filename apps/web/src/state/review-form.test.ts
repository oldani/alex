import { describe, expect, it } from "vitest";
import { parseReviewArgs, reviewCommand } from "./review-form";

describe("/review", () => {
  it("fills in the target its arguments name, and keeps the rest as instructions", () => {
    expect(reviewCommand("/review range a1..b2 check the tests")).toBe(
      "range a1..b2 check the tests",
    );
    expect(parseReviewArgs("range a1..b2 check the tests")).toEqual({
      target: { kind: "range", from: "a1", to: "b2" },
      instructions: "check the tests",
    });
    expect(parseReviewArgs("look at naming")).toEqual({
      instructions: "look at naming",
    });
    expect(reviewCommand("please /review this")).toBeUndefined();
  });
});
