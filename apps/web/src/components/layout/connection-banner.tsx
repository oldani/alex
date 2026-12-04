import { Show } from "solid-js";
import { useContext } from "solid-js";
import { AppDataContext } from "@/data/app-data";

/** "Reconnecting…" while the socket is down; a signed-out device is already on its way to /signin. */
export function ConnectionBanner() {
  const data = useContext(AppDataContext);
  return (
    <Show when={data.connection().kind === "reconnecting"}>
      <div
        role="status"
        class="pointer-events-none fixed inset-x-0 top-3 z-40 flex justify-center pt-safe"
      >
        <span class="rounded-3xl border border-transparent bg-popover px-3.5 py-2 text-xs text-subtle-foreground ring-1 ring-floating-ring">
          Reconnecting…
        </span>
      </div>
    </Show>
  );
}
