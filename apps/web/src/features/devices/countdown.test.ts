import { expect, it } from "vitest";
import { secondsRemaining, countdownText } from "./countdown";
it("counts down by wall clock, including a suspended tab and expiry", () => {
  expect(secondsRemaining(600000, 0)).toBe(600);
  expect(secondsRemaining(600000, 599001)).toBe(1);
  expect(secondsRemaining(600000, 900000)).toBe(0);
  expect(countdownText(600)).toBe("10:00");
  expect(countdownText(61)).toBe("1:01");
});
