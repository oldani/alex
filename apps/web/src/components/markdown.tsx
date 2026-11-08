import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Button } from "@/components/ui/button";
function Code({
  text,
  language,
}: {
  text: string;
  language?: string | undefined;
}) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(false);
  return (
    <div className="my-3 overflow-hidden rounded-md border bg-muted">
      <div className="flex items-center justify-between gap-2 px-3 py-1 text-xs text-muted-foreground">
        <span>{language ?? "Code"}</span>
        <Button
          size="xs"
          variant="ghost"
          onClick={() => {
            if (!navigator.clipboard) {
              setError(true);
              return;
            }
            void navigator.clipboard.writeText(text).then(
              () => {
                setCopied(true);
                setError(false);
              },
              () => setError(true),
            );
          }}
        >
          {error ? "Copy failed" : copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <pre className="overflow-x-auto p-3">
        <code>{text}</code>
      </pre>
    </div>
  );
}
export function Markdown({ text }: { text: string }) {
  return (
    <div className="conversation-markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre: ({ children }) => <div>{children}</div>,
          code: ({ children, className }) => {
            const text = String(children);
            return className || text.endsWith("\n") ? (
              <Code
                text={text.replace(/\n$/, "")}
                language={className?.replace(/^language-/, "")}
              />
            ) : (
              <code>{children}</code>
            );
          },
          a: ({ children, href }) => (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
          img: ({ alt, src }) => (
            <a href={src} target="_blank" rel="noreferrer">
              {alt || "Image"} (open image)
            </a>
          ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
