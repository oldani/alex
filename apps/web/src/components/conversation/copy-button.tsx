import { Check, Copy } from "@lucide/solid";
import { createSignal, onSettled } from "solid-js";
import type { ButtonSize } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";

const swap =
  "col-start-1 row-start-1 transition-[opacity,scale,filter] duration-300 ease-swap";
const hidden = "opacity-0 motion-safe:scale-25 motion-safe:blur-xs";

/** Copies `text`; Copy swaps to Check for two seconds. */
export function CopyButton(props: {
  text: string;
  label: string;
  size?: ButtonSize;
  class?: string;
}) {
  const [copied, setCopied] = createSignal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  onSettled(() => () => clearTimeout(timer));
  return (
    <IconButton
      label={copied() ? "Copied" : props.label}
      size={props.size ?? "xs"}
      disabled={!props.text}
      class={props.class}
      onClick={() => {
        void navigator.clipboard?.writeText(props.text).then(() => {
          setCopied(true);
          clearTimeout(timer);
          timer = setTimeout(() => setCopied(false), 2000);
        });
      }}
    >
      <span class="grid">
        <span class={[swap, { [hidden]: copied() }]}>
          <Copy />
        </span>
        <span class={[swap, "text-link", { [hidden]: !copied() }]}>
          <Check />
        </span>
      </span>
    </IconButton>
  );
}
