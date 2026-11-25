import { LiveTokenizer } from "@pierre/highlights";
import pierreLight from "@pierre/highlights/themes/pierre-light";
import pierreDark from "@pierre/highlights/themes/pierre-dark";

// One isolated lexer per mounted script; live edits also handle preview expansion
// and replaced code, while append-only streaming retains previous lexer state.
export function createCodeHighlighter() {
  const tokenizer = new LiveTokenizer({
    lang: "javascript",
    themes: { light: pierreLight, dark: pierreDark },
    defaultColor: false,
  });
  let previous = "";

  return {
    highlight(code: string) {
      if (code.startsWith(previous)) {
        const line = tokenizer.lineCount - 1;
        const end = { line, character: tokenizer.getLineLength(line) };
        tokenizer.applyEdits([
          { range: { start: end, end }, newText: code.slice(previous.length) },
        ]);
      } else {
        tokenizer.reset(code);
      }
      previous = code;

      return Array.from({ length: tokenizer.lineCount }, (_, line) =>
        tokenizer.getLineTokens(line).tokens.map((token, index) => (
          <span
            // oxlint-disable-next-line react/no-array-index-key -- tokens are stateless spans in source order.
            key={index}
            style={{ ...token.htmlStyle }}
            className="text-(--hls-light) dark:text-(--hls-dark) [font-style:var(--hls-light-font-style,normal)] dark:[font-style:var(--hls-dark-font-style,normal)] [font-weight:var(--hls-light-font-weight,normal)] dark:[font-weight:var(--hls-dark-font-weight,normal)]"
          >
            {token.content}
          </span>
        )),
      );
    },
    dispose() {
      tokenizer.dispose();
    },
  };
}
