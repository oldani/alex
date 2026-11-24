import { expect, it } from "vitest";
import { parseReviewArgs, reviewCommand } from "./review-args";

it("parses each target form with instructions after the reference", () => {
  expect(parseReviewArgs("")).toEqual({ instructions: "" });
  expect(parseReviewArgs("uncommitted focus on mobile")).toEqual({
    target: { kind: "uncommitted" },
    instructions: "focus on mobile",
  });
  expect(parseReviewArgs("commit abc123 check errors")).toEqual({
    target: { kind: "commit", ref: "abc123" },
    instructions: "check errors",
  });
  expect(parseReviewArgs("range abc..def")).toEqual({
    target: { kind: "range", from: "abc", to: "def" },
    instructions: "",
  });
  expect(parseReviewArgs("range abc tests")).toEqual({
    target: { kind: "range", from: "abc" },
    instructions: "tests",
  });
  expect(parseReviewArgs("branch main")).toEqual({
    target: { kind: "branch", base: "main" },
    instructions: "",
  });
  // A mode without its reference, or no mode: the dialog picks the target.
  expect(parseReviewArgs("commit")).toEqual({ instructions: "" });
  expect(parseReviewArgs("look at the tests")).toEqual({
    instructions: "look at the tests",
  });
});

it("recognizes a /review command and its arguments", () => {
  expect(reviewCommand("/review")).toBe("");
  expect(reviewCommand(" /review commit abc\nmore ")).toBe("commit abc\nmore");
  expect(reviewCommand("/reviewer")).toBeUndefined();
  expect(reviewCommand("please /review")).toBeUndefined();
});
