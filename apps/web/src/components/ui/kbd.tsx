import type { JSX } from "@solidjs/web";

/** A key cap. `decorative` hides it from the name of the button it sits in. */
export function Kbd(props: {
  children: JSX.Element;
  class?: string;
  decorative?: boolean;
}) {
  return (
    <kbd
      aria-hidden={props.decorative ? "true" : undefined}
      class={[
        "inline-flex h-5 min-w-5 items-center justify-center rounded-lg bg-muted px-1 font-sans text-xs font-medium text-muted-foreground",
        props.class,
      ]}
    >
      {props.children}
    </kbd>
  );
}
