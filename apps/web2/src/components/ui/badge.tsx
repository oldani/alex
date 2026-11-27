import type { JSX } from "@solidjs/web";

export function Badge(props: {
  tone?: "neutral" | "attention";
  children: JSX.Element;
  class?: string;
  "aria-label"?: string;
}) {
  return (
    <span
      aria-label={props["aria-label"]}
      class={[
        "inline-flex h-5 min-w-5 items-center justify-center rounded-2xl px-1.5 font-mono text-xs font-medium tabular-nums",
        props.tone === "attention"
          ? "bg-attention-muted text-attention"
          : "bg-secondary text-subtle-foreground",
        props.class,
      ]}
    >
      {props.children}
    </span>
  );
}
