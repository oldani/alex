import { expect, it } from "vitest";
import { reportMessage, reviewMessage } from "@plugins/reviews/prompt";
import { splitReport, splitReviewPrompt } from "./review-text";

const target = { kind: "uncommitted" as const };

it("finds the report in a parent's message", () => {
  const text = reportMessage(
    { id: "r1", target },
    "Review uncommitted changes.",
    "## Open\n1. a.ts:1\n\n## Fixed\nNone",
  );
  expect(splitReport(text)).toEqual({
    before:
      'Review report from "Review uncommitted changes." (uncommitted changes).',
    conversation: "r1",
    report: "## Open\n1. a.ts:1\n\n## Fixed\nNone",
    after: expect.stringMatching(/^Address the open findings/),
  });
  expect(splitReport("Just a message")).toBeUndefined();
});

it("folds a review's first message to its heading and the owner's instructions", () => {
  expect(
    splitReviewPrompt(reviewMessage(target, "Check mobile", false)),
  ).toEqual({
    heading: "Review uncommitted changes.",
    instructions: "Check mobile",
  });
  expect(splitReviewPrompt(reviewMessage(target, "", true))).toEqual({
    heading: "Review uncommitted changes.",
    instructions: "",
  });
  expect(splitReviewPrompt("Review this please")).toBeUndefined();
});
