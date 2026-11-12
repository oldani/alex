import { expect, it } from "vitest";
import { snippetParts } from "./snippet";

it("splits marked matches from plain text, keeping markup as text", () => {
  expect(snippetParts("a \u0002walrus\u0003 <b>sings</b>…")).toEqual([
    { text: "a ", match: false, at: 0 },
    { text: "walrus", match: true, at: 3 },
    { text: " <b>sings</b>…", match: false, at: 10 },
  ]);
  expect(snippetParts("")).toEqual([]);
  expect(
    snippetParts("\u0002x\u0003\u0002y\u0003").map(({ text, match }) => ({
      text,
      match,
    })),
  ).toEqual([
    { text: "x", match: true },
    { text: "y", match: true },
  ]);
});
