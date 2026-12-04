import { ArrowUp, AudioLines } from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import { createSignal, onSettled, Show } from "solid-js";
import { IconButton } from "@/components/ui/icon-button";
import { createPopoverController } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import type { GitBranchControl } from "@/state/git-branch-control";
import type { HandsFree } from "@/state/voice/hands-free";
import type { ModelChoice } from "@/state/model-choice";
import {
  textFieldAdapter,
  type TextEditorAdapter,
} from "@/components/ui/trigger-menu";
import type { Completions, SlashItem } from "@/state/completions";
import { BranchPicker } from "./branch-picker";
import { CompletionMenu } from "./completion-menu";
import { HandsFreeDock } from "./hands-free-dock";
import { ModelPicker } from "./model-picker";

export type ComposerProps = {
  draft: string;
  onDraftChange: (text: string) => void;
  placeholder: string;
  /** Resolves once the message is accepted; a refusal resolves with its message. */
  send: (
    text: string,
    /** While a run goes on: steer it (Enter), or queue a follow-up (Alt+Enter). */
    mode: "steer" | "followUp",
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
  /** "" when Send is allowed. */
  disabledReason: string;
  /** Shown under the box. */
  error?: string | undefined;
  models: ModelChoice;
  /** Left of the row under the box, such as the checkout picker. */
  footerStart?: JSX.Element;
  /** The right of that row; absent shows nothing. */
  branch?: GitBranchControl | undefined;
  /** Runs when the message box gains focus, to read the checkout's git state again. */
  onFocus?: () => void;
  ref?: (api: ComposerApi) => void;
  /** A run goes on: Send steers it, and Esc ends it. */
  running?: boolean;
  onStop?: () => void;
  /** `/` commands and `@` files, completed at the caret. */
  completions?: Completions | undefined;
  /**
   * Runs a page command chosen from the `/` list, like `/tree`, with the text after it as `args` when it takes
   * any. `false` leaves it in the message as text.
   */
  onCommand?: (name: string, args: string) => boolean;
  /** Send works on a blank message: something else carries it, like review comments. */
  sendableBlank?: boolean;
  /** Above the box, such as the queued messages. */
  above?: JSX.Element;
  /** In the box's footer before the model picker, such as the context meter. */
  tools?: JSX.Element;
  class?: string;
  /** Classes for the box and the row under it, such as first-load motion. */
  boxClass?: JSX.ClassValue;
  footerClass?: JSX.ClassValue;
  /** Hands-free: a button in the box's footer, and a dock that replaces the box while it's on. */
  voice?: HandsFree | undefined;
};

/** What the page can do to its composer from elsewhere, like a shortcut. */
export type ComposerApi = {
  focus(): void;
  /** `event`: what opened it, such as a shortcut's key, so a keyboard open doesn't animate. */
  openModels(event?: Event): void;
};

/** The message box, its footer and the row under it. It knows nothing about drafts versus conversations. */
export function Composer(props: ComposerProps) {
  let box: HTMLDivElement | undefined;
  let textarea: HTMLTextAreaElement | undefined;
  const [sending, setSending] = createSignal(false);
  const blank = () => !props.draft.trim() && !props.sendableBlank;
  const blocked = () => blank() || !!props.disabledReason || sending();
  const send = async (mode: "steer" | "followUp" = "steer") => {
    if (blocked()) return;
    setSending(true);
    try {
      await props.send(props.draft, mode);
    } finally {
      setSending(false);
    }
  };
  const [completionTarget, setCompletionTarget] = createSignal<{
    anchor: HTMLDivElement;
    editor: TextEditorAdapter;
  }>();
  // A command that takes arguments takes the rest of the message; one that doesn't leaves it in the box.
  const command = (item: SlashItem, match: { start: number; end: number }) => {
    const text = props.draft;
    // The token goes whole, even when the caret is inside it.
    const rest = text.slice(match.end).replace(/^\S*/, "");
    const args = item.argumentHint ? rest.trim() : "";
    if (!props.onCommand?.(item.name, args)) return false;
    const range = item.argumentHint
      ? { start: 0, end: text.length }
      : {
          start: match.start,
          end: text.length - rest.replace(/^ /, "").length,
        };
    completionTarget()?.editor.replace(range, "");
    return true;
  };
  const modelPicker = createPopoverController();
  onSettled(() => {
    props.ref?.({
      focus: () => textarea?.focus(),
      openModels: (event) =>
        void modelPicker.setOpen(
          true,
          event ? { event, reason: "shortcut" } : {},
        ),
    });
    if (box && textarea)
      setCompletionTarget({ anchor: box, editor: textFieldAdapter(textarea) });
    // On touch-first devices Return is a newline, suggestions open or not (a tap picks one). The completion menu
    // listens before the textarea does, so stop Return first, at the window, and let the browser insert the line.
    const coarse = window.matchMedia("(pointer: coarse)");
    const newline = (event: KeyboardEvent) => {
      if (
        event.target === textarea &&
        event.key === "Enter" &&
        !event.isComposing &&
        coarse.matches
      )
        event.stopImmediatePropagation();
    };
    window.addEventListener("keydown", newline, true);
    return () => window.removeEventListener("keydown", newline, true);
  });
  const voicePhase = () => props.voice?.phase();
  return (
    <div class={["flex flex-col", props.class]}>
      <Show when={!voicePhase()}>{props.above}</Show>
      <Show when={props.voice}>
        {(voice) => (
          <Show when={voice().phase()}>
            {(phase) => (
              <HandsFreeDock
                phase={phase()}
                mode={voice().mode()}
                talking={voice().talking()}
                level={voice().level()}
                unsent={voice().unsent()}
                setMode={(mode) => voice().setMode(mode)}
                talk={(on) => voice().talk(on)}
                cancel={() => voice().cancel()}
                stopSpeaking={() => voice().stopSpeaking()}
                retry={() => voice().retry()}
                typeInstead={() => {
                  voice().off();
                  requestAnimationFrame(() => textarea?.focus());
                }}
              />
            )}
          </Show>
        )}
      </Show>
      {/* Hidden, not unmounted, while the dock replaces it: the draft and the menu's anchor stay. */}
      <div
        ref={(element) => (box = element)}
        hidden={!!voicePhase()}
        data-composer-box=""
        class={[
          "flex flex-col rounded-4xl border border-input bg-card text-card-foreground focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30",
          props.boxClass,
        ]}
      >
        <label for="composer-message" class="sr-only">
          Message
        </label>
        <Textarea
          id="composer-message"
          ref={(element: HTMLTextAreaElement) => (textarea = element)}
          bare
          rows={3}
          autoResize
          value={props.draft}
          onValueChange={(value) => props.onDraftChange(value)}
          placeholder={props.placeholder}
          onFocus={() => {
            props.onFocus?.();
            props.completions?.refresh();
          }}
          onKeyDown={(event: KeyboardEvent) => {
            // The completion menu took it: Enter chose an item, Esc closed the menu.
            if (event.isComposing || event.defaultPrevented) return;
            if (event.key === "Escape" && props.running && props.onStop) {
              event.preventDefault();
              props.onStop();
              return;
            }
            if (event.key !== "Enter" || event.shiftKey) return;
            if (window.matchMedia("(pointer: coarse)").matches) return;
            event.preventDefault();
            void send(event.altKey ? "followUp" : "steer");
          }}
          class="max-h-64 min-h-24 p-4 pb-1.5 leading-6"
        />
        <Show when={props.completions}>
          {(completions) => (
            <Show when={completionTarget()}>
              {(target) => (
                <CompletionMenu
                  completions={completions()}
                  anchor={target().anchor}
                  editor={target().editor}
                  onCommand={command}
                />
              )}
            </Show>
          )}
        </Show>
        <div class="flex items-center gap-1 border-t border-border p-1.25">
          <span class="flex-1" />
          {props.tools}
          <ModelPicker
            models={props.models}
            controller={modelPicker}
            returnFocus={() => textarea}
            class="min-w-0 shrink!"
          />
          <Show when={props.voice}>
            {(voice) => (
              <IconButton
                label="Hands-free"
                side="top"
                aria-pressed={voice().on() ? "true" : "false"}
                onClick={() => voice().toggle()}
                class={["rounded-xl", { "bg-accent": voice().on() }]}
              >
                <AudioLines />
              </IconButton>
            )}
          </Show>
          <IconButton
            label={props.running ? "Steer" : "Send"}
            hint={props.disabledReason || undefined}
            side="top"
            focusableWhenDisabled
            disabled={blocked()}
            onClick={(event: MouseEvent) =>
              void send(event.altKey ? "followUp" : "steer")
            }
            class="rounded-xl bg-primary text-primary-foreground hover:not-disabled:not-data-disabled:bg-primary/90 hover:not-disabled:not-data-disabled:text-primary-foreground"
          >
            <ArrowUp />
          </IconButton>
        </div>
      </div>
      <Show when={props.error}>
        <p role="alert" class="mt-2 px-1 text-start text-xs text-destructive">
          {props.error}
        </p>
      </Show>
      <Show when={props.disabledReason}>
        <p class="mt-2 px-1 text-start text-xs text-muted-foreground">
          {props.disabledReason}
        </p>
      </Show>
      <div
        class={[
          "mt-2.5 flex min-w-0 items-center justify-between gap-2",
          props.footerClass,
        ]}
      >
        <span class="flex min-w-0 items-center">{props.footerStart}</span>
        <Show when={props.branch}>
          {(branch) => <BranchPicker control={branch()} />}
        </Show>
      </div>
    </div>
  );
}
