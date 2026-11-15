import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { codeToTokens } from "@pierre/highlights";
import pierreLight from "@pierre/highlights/themes/pierre-light";
import pierreDark from "@pierre/highlights/themes/pierre-dark";
import { createCodeHighlighter } from "./highlighter";

it("highlights streamed, expanded, and replaced scripts with both palettes", () => {
  const highlighter = createCodeHighlighter();
  const fresh = createCodeHighlighter();
  try {
    for (const code of [
      "",
      "const message = `hello",
      "const message = `hello\n",
      "const message = `hello\nworld`;\n// comment\nconsole.log(message);",
      "const message",
      "/* replacement\nstill a comment */\nconst emoji = '👋';",
      "",
    ]) {
      const lines = highlighter.highlight(code);
      expect(
        lines.map((line) => line.map((token) => token.props.children).join("")),
      ).toEqual(code.split("\n"));
      expect(renderToStaticMarkup(lines)).toBe(
        renderToStaticMarkup(fresh.highlight(code)),
      );
      const expected = codeToTokens(code, {
        lang: "javascript",
        themes: { light: pierreLight, dark: pierreDark },
        defaultColor: false,
      });
      expect(
        lines.map((line) => line.map((token) => token.props.style)),
      ).toEqual(
        expected.tokens.map((line) => line.map((token) => token.htmlStyle)),
      );
    }
  } finally {
    highlighter.dispose();
    fresh.dispose();
  }
});
