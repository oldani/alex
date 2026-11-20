import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Copies `path`, saying so for a moment. */
export function CopyPathButton({
  path,
  ...props
}: { path: string } & Omit<React.ComponentProps<typeof Button>, "onClick">) {
  const [copied, setCopied] = useState<"copied" | "failed">();
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(undefined), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      {...props}
      onClick={() =>
        void navigator.clipboard?.writeText(path).then(
          () => setCopied("copied"),
          () => setCopied("failed"),
        )
      }
    >
      {copied === "copied" ? (
        <Check className="size-4.5" data-icon="inline-start" />
      ) : (
        <Copy className="size-4.5" data-icon="inline-start" />
      )}
      {copied === "copied"
        ? "Copied"
        : copied === "failed"
          ? "Couldn't copy"
          : "Copy path"}
    </Button>
  );
}
