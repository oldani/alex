import { expect, it } from "vitest";
import { speechText } from "./speech-text";

it("speaks headings, link labels, inline code and list items, not visual blocks", () => {
  expect(
    speechText(
      [
        "# Changes",
        "",
        "[Read this](https://example.com) and run `npm test`",
        "",
        "```ts",
        "doNotRead()",
        "```",
        "",
        "- First",
        "- Second!",
        "",
        "![Not spoken](photo.png)",
        "",
        "| Header |",
        "| --- |",
        "| Skip |",
        "",
        "[Reference][ref]",
        "",
        "[ref]: https://example.com",
        "",
        "<details>not spoken</details>",
      ].join("\n"),
    ),
  ).toBe("Changes. Read this and run npm test. First. Second! Reference.");
});

it("stops at the last complete sentence that fits", () => {
  const first = `We ${"checked ".repeat(45).trim()}.`;
  expect(speechText(`${first} ${"More ".repeat(55)}text.`)).toBe(
    `${first} More on the screen.`,
  );
});

it("cuts very long unbroken sentences at 400 characters", () => {
  expect(speechText("a".repeat(600))).toBe(
    `${"a".repeat(400)} More on the screen.`,
  );
});

it("uses the default for an answer containing only code", () => {
  expect(speechText("```\nhello\n```")).toBe("Done. Check the screen.");
});
