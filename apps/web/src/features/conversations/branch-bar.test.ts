import { expect, it } from "vitest";
import { barState, nextBar, readBranchBar } from "./branch-bar";

const bar = { conversation: "c", previous: "1", branch: "2" };

it("goes back past empty branches the picks dropped", () => {
  // A pick from branch 1 made branch 2.
  expect(nextBar(null, "c", "1", { branch: "2", dropped: null })).toEqual(bar);
  // Another pick before sending: branch 2 was empty and dropped, Cancel still goes back to 1.
  expect(nextBar(bar, "c", "2", { branch: "3", dropped: "2" })).toEqual({
    ...bar,
    branch: "3",
  });
  // Picking where the bar pointed ends it; picking where the branch already ends keeps it.
  expect(nextBar(bar, "c", "2", { branch: "1", dropped: "2" })).toBeNull();
  expect(nextBar(bar, "c", "2", { branch: "2", dropped: null })).toBe(bar);
  // A branch with messages is a place to go back to.
  expect(nextBar(bar, "c", "2", { branch: "4", dropped: null })).toEqual({
    conversation: "c",
    previous: "2",
    branch: "4",
  });
});

it("reads only this page load's bars", () => {
  expect(readBranchBar(barState(bar))).toEqual(bar);
  // Written before a reload (another page load), or by an older build.
  expect(
    readBranchBar({ "alex.branched": { ...bar, page: "earlier" } }),
  ).toBeNull();
  expect(readBranchBar({ "alex.branched": bar })).toBeNull();
  expect(readBranchBar(null)).toBeNull();
});
