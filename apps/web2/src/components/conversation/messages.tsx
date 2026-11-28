import { ChevronRight, GitBranchPlus, Pencil } from "@lucide/solid";
import { createSignal, For, Show } from "solid-js";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { IconButton } from "@/components/ui/icon-button";
import { SHOWN_IMAGES } from "@/state/tool-info";
import { textOf, type UserItem } from "@/state/transcript";
import { CopyButton } from "./copy-button";
import { Markdown } from "./markdown";

const actions =
  "flex items-center gap-0.5 opacity-0 transition-opacity duration-150 ease group-hover/message:opacity-100 group-focus-within/message:opacity-100 pointer-coarse:opacity-100";

export function UserMessage(props: {
  item: UserItem;
  onEdit?: (entry: number) => void;
}) {
  const parts = () =>
    typeof props.item.content === "string"
      ? [{ type: "text" as const, text: props.item.content }]
      : props.item.content;
  return (
    <div class="group/message flex flex-col items-end gap-1">
      <div class="max-w-4/5 rounded-3xl bg-secondary px-3.5 py-2.5 text-base whitespace-pre-wrap text-secondary-foreground md:text-sm">
        <For each={parts()}>
          {(part) => (
            <Show
              when={part.type === "image" && part}
              fallback={<span>{part.type === "text" ? part.text : ""}</span>}
            >
              {(image) => (
                <Show
                  when={SHOWN_IMAGES.has(image().mimeType)}
                  fallback={<span>Image preview unavailable</span>}
                >
                  <img
                    src={`data:${image().mimeType};base64,${image().data}`}
                    alt="Attachment"
                    loading="lazy"
                    class="my-1 max-h-64 max-w-full rounded-2xl object-contain"
                  />
                </Show>
              )}
            </Show>
          )}
        </For>
      </div>
      <div class="flex h-6 items-center gap-2">
        <Show when={props.item.outgoing}>
          {(status) => (
            <span role="status" class="text-xs text-muted-foreground">
              {status() === "sending" ? "Sending…" : "Queued"}
            </span>
          )}
        </Show>
        <span class={actions}>
          <CopyButton text={textOf(props.item.content)} label="Copy message" />
          <Show
            when={
              props.item.editable &&
              props.item.entryId !== undefined &&
              props.onEdit
            }
          >
            <IconButton
              label="Edit message"
              size="xs"
              onClick={() => props.onEdit?.(props.item.entryId ?? 0)}
            >
              <Pencil />
            </IconButton>
          </Show>
        </span>
      </div>
    </div>
  );
}

export function AssistantText(props: {
  text: string;
  /** Branch from here: continues after this answer. */
  onBranch?: (() => void) | undefined;
  streaming?: boolean;
}) {
  return (
    <div class="group/message flex flex-col gap-1">
      <Markdown
        text={props.text}
        class="text-base leading-7 md:text-sm md:leading-6"
      />
      <Show when={!props.streaming}>
        <span class={actions}>
          <CopyButton text={props.text} label="Copy message" />
          <Show when={props.onBranch}>
            {(branch) => (
              <IconButton
                label="Branch from here"
                size="xs"
                onClick={() => branch()()}
              >
                <GitBranchPlus />
              </IconButton>
            )}
          </Show>
        </span>
      </Show>
    </div>
  );
}

export function Thinking(props: {
  text: string;
  redacted: boolean;
  defaultOpen: boolean;
}) {
  const [open, setOpen] = createSignal(() => props.defaultOpen);
  return (
    <Collapsible open={open()} onOpenChange={setOpen}>
      <CollapsibleTrigger class="group flex h-7 cursor-default items-center gap-1.5 rounded-xl px-2 text-sm text-muted-foreground outline-none transition-hover hover:bg-accent hover:text-accent-foreground focus-visible:ring-3 focus-visible:ring-ring/30">
        <ChevronRight
          size={12}
          class="transition-[rotate] duration-200 ease-out group-data-open:rotate-90"
        />
        Thinking
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <p class="border-s border-border ms-3.5 ps-3 py-1 text-sm whitespace-pre-wrap text-muted-foreground">
          {props.redacted ? "The provider hid this thinking." : props.text}
        </p>
      </CollapsiblePanel>
    </Collapsible>
  );
}

export function Marker(props: { label: string }) {
  return (
    <div class="flex items-center gap-3 py-1 text-xs text-muted-foreground">
      <span class="h-px flex-1 bg-border" />
      {props.label}
      <span class="h-px flex-1 bg-border" />
    </div>
  );
}
