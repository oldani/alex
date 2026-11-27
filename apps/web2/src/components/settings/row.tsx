import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

/** A settings row: the label (and a description) on the left, the control on the right. */
export function SettingRow(props: {
  label: JSX.Element;
  description?: JSX.Element;
  children?: JSX.Element;
  class?: string;
}) {
  return (
    <div
      class={[
        "flex items-center justify-between gap-4 border-t border-border py-3 text-sm first:border-t-0 max-md:flex-wrap",
        props.class,
      ]}
    >
      <div class="flex min-w-0 flex-col gap-0.5">
        <span class="min-w-0">{props.label}</span>
        <Show when={props.description}>
          <span class="text-xs text-muted-foreground">{props.description}</span>
        </Show>
      </div>
      <div class="flex min-w-0 shrink-0 items-center gap-1">
        {props.children}
      </div>
    </div>
  );
}

/** A group's heading, above its rows. */
export function SettingGroup(props: {
  title?: string;
  description?: JSX.Element;
  children: JSX.Element;
}) {
  return (
    <section class="flex flex-col pt-4 first:pt-0">
      <Show when={props.title}>
        <h3 class="text-sm font-semibold">{props.title}</h3>
      </Show>
      <Show when={props.description}>
        <p class="mt-0.5 text-xs text-muted-foreground">{props.description}</p>
      </Show>
      <div class="mt-1 flex flex-col">{props.children}</div>
    </section>
  );
}

export function ErrorLine(props: { children: string }) {
  return (
    <Show when={props.children}>
      <p role="alert" class="py-2 text-xs text-destructive">
        {props.children}
      </p>
    </Show>
  );
}
