export type DotTone = "attention" | "working" | "settled" | "connected";

export function StatusDot(props: { tone: DotTone; class?: string }) {
  return (
    <span
      aria-hidden="true"
      class={[
        "inline-block size-1.5 shrink-0 rounded-full",
        {
          "bg-attention": props.tone === "attention",
          "bg-link motion-safe:animate-pulse": props.tone === "working",
          "border border-faint": props.tone === "settled",
          "bg-added": props.tone === "connected",
        },
        props.class,
      ]}
    />
  );
}
