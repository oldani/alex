import type { JSX } from "@solidjs/web";

export function Kbd(props: { children: JSX.Element; class?: string }) {
  return (
    <kbd
      class={[
        "inline-flex h-5 min-w-5 items-center justify-center rounded-lg bg-muted px-1 font-sans text-xs font-medium text-muted-foreground",
        props.class,
      ]}
    >
      {props.children}
    </kbd>
  );
}
