import type { CSSProperties } from "react";
import { createHighlighterCore, type GrammarState } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";

// Loaded on demand by useHighlightedCode; only codemode's language is bundled.
const highlighter = createHighlighterCore({
  themes: [
    import("shiki/themes/github-light.mjs"),
    import("shiki/themes/github-dark.mjs"),
  ],
  langs: [import("shiki/langs/javascript.mjs")],
  engine: createJavaScriptRegexEngine({ forgiving: true }),
});

export async function loadHighlighter() {
  const shiki = await highlighter;
  return {
    highlight(code: string, state?: GrammarState) {
      const { tokens } = shiki.codeToTokens(code, {
        lang: "javascript",
        themes: { light: "github-light", dark: "github-dark" },
        defaultColor: false,
        ...(state ? { grammarState: state } : {}),
      });
      return {
        lines: tokens.map((line) =>
          line.map((token, index) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: tokens are stateless spans in source order.
              key={index}
              style={token.htmlStyle as CSSProperties}
              className="text-(--shiki-light) dark:text-(--shiki-dark)"
            >
              {token.content}
            </span>
          )),
        ),
        state: shiki.getLastGrammarState(tokens),
      };
    },
  };
}
