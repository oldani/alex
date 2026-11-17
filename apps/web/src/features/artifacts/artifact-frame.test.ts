import { expect, it } from "vitest";
import { frameMessage, frameUrl } from "./artifact-frame";

it("accepts messages only from its own frame, on its channel", () => {
  const own = {} as Window;
  const other = {} as Window;
  const size = { channel: "alex-artifact", type: "size", height: 320 };
  expect(frameMessage({ source: own, data: size }, own)).toEqual({
    type: "size",
    height: 320,
  });
  expect(frameMessage({ source: other, data: size }, own)).toBeUndefined();
  expect(frameMessage({ source: own, data: size }, null)).toBeUndefined();
  expect(
    frameMessage({ source: own, data: { ...size, channel: "x" } }, own),
  ).toBeUndefined();
  expect(
    frameMessage({ source: own, data: { ...size, height: "9e9" } }, own),
  ).toBeUndefined();
  const escaped = { channel: "alex-artifact", type: "escape" };
  expect(frameMessage({ source: own, data: escaped }, own)).toEqual({
    type: "escape",
  });
  expect(frameMessage({ source: other, data: escaped }, own)).toBeUndefined();
});

it("names one version of one conversation's artifact", () => {
  expect(frameUrl("c-1", "chart", 2)).toBe(
    "/artifact-frame?conversation=c-1&id=chart&version=2",
  );
});
