import * as React from "react";

import type { createCodeHighlighter } from "@/lib/highlighter";

/** Highlights is loaded only when a codemode script is shown. */
export function useHighlightedCode(value: string) {
  // A trailing newline would render as an extra empty line.
  const code = value.endsWith("\n") ? value.slice(0, -1) : value;
  const highlighter = React.useRef<ReturnType<
    typeof createCodeHighlighter
  > | null>(null);
  const [highlighted, setHighlighted] = React.useState<{
    code: string;
    lines: React.ReactNode[];
  } | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    import("@/lib/highlighter")
      .then(({ createCodeHighlighter }) => {
        if (cancelled) return;
        highlighter.current ??= createCodeHighlighter();
        setHighlighted({ code, lines: highlighter.current.highlight(code) });
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [code]);

  React.useEffect(
    () => () => {
      highlighter.current?.dispose();
      highlighter.current = null;
    },
    [],
  );

  return highlighted?.code === code ? highlighted.lines : code.split("\n");
}
