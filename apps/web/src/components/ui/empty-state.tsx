import { LucideProvider } from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

export function EmptyState(props: {
  icon?: JSX.Element;
  title: string;
  description?: JSX.Element;
  children?: JSX.Element;
  class?: string;
}) {
  return (
    <div
      class={[
        "flex flex-col items-center justify-center gap-1.5 px-6 py-8 text-center",
        props.class,
      ]}
    >
      <Show when={props.icon}>
        <span class="mb-1 text-muted-foreground">
          <LucideProvider size={20} strokeWidth={1.5} absoluteStrokeWidth>
            {props.icon}
          </LucideProvider>
        </span>
      </Show>
      <p class="text-sm font-medium text-foreground">{props.title}</p>
      <Show when={props.description}>
        <p class="text-xs text-muted-foreground">{props.description}</p>
      </Show>
      {props.children}
    </div>
  );
}
