import { expect, it } from "vitest";
import { frameMessage, frameUrl } from "./artifact-frame";

it("accepts messages only from its own frame, on its channel", () => {
  const own = {} as Window;
  const other = {} as Window;
  const data = {
    channel: "alex-artifact",
    level: "size",
    message: "",
    height: 320,
  };
  expect(frameMessage({ source: own, data }, own)).toEqual({
    level: "size",
    message: "",
    height: 320,
  });
  expect(frameMessage({ source: other, data }, own)).toBeUndefined();
  expect(frameMessage({ source: own, data }, null)).toBeUndefined();
  expect(
    frameMessage({ source: own, data: { ...data, channel: "x" } }, own),
  ).toBeUndefined();
  expect(
    frameMessage({ source: own, data: { ...data, height: "9e9" } }, own),
  ).toEqual({ level: "size", message: "" });
});

it("names one version of one conversation's artifact", () => {
  expect(frameUrl("c-1", "chart", 2)).toBe(
    "/artifact-frame?conversation=c-1&id=chart&version=2",
  );
});
