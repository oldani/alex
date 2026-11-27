import type { JSX } from "@solidjs/web";

export function SectionLabel(props: { children: JSX.Element; class?: string }) {
  return (
    <span
      class={[
        "text-xs font-medium tracking-wider text-muted-foreground uppercase",
        props.class,
      ]}
    >
      {props.children}
    </span>
  );
}
