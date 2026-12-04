import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

export const settingLink =
  "flex min-h-11 min-w-0 cursor-default items-center gap-3 px-4 py-2.5 text-start text-sm transition-hover hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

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
        "flex min-h-11 items-center justify-between gap-x-4 gap-y-2 border-t border-border px-4 py-2.5 text-sm first:border-t-0 max-md:flex-wrap",
        props.class,
      ]}
    >
      <div class="flex min-w-0 flex-col gap-0.5">
        <span class="min-w-0">{props.label}</span>
        <Show when={props.description}>
          <span class="text-xs text-muted-foreground">{props.description}</span>
        </Show>
      </div>
      <div class="flex min-w-0 max-w-full shrink-0 flex-wrap items-center gap-1">
        {props.children}
      </div>
    </div>
  );
}

/** A group's heading, above its rows. */
export function SettingGroup(props: {
  title?: string;
  action?: JSX.Element;
  description?: JSX.Element;
  children: JSX.Element;
}) {
  return (
    <section class="flex flex-col gap-1.5 pt-4 first:pt-0">
      <Show when={props.title}>
        <div class="flex items-center justify-between gap-2 ps-4 pe-2">
          <h3 class="text-sm font-semibold text-muted-foreground">
            {props.title}
          </h3>
          {props.action}
        </div>
      </Show>
      <div class="flex flex-col overflow-hidden rounded-2xl bg-card empty:hidden [&>p]:px-4">
        {props.children}
      </div>
      <Show when={props.description}>
        <p class="px-4 text-xs text-muted-foreground">{props.description}</p>
      </Show>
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
