import { LoaderCircle } from "@lucide/solid";

export function Spinner(props: { class?: string }) {
  return (
    <span class={["inline-flex text-muted-foreground", props.class]}>
      <LoaderCircle class="motion-safe:animate-spin" />
    </span>
  );
}
