// Adapted from apps/web/src/components/hands-free-dock.tsx.
import { Keyboard, Mic, RotateCcw, Square } from "@lucide/solid";
import { createMemo, Match, Show, Switch } from "solid-js";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import type { Mode, Phase } from "@/state/voice/machine";

const preparingLabels = {
  build: "Building the voice helper…",
  download: "Downloading voice models…",
  compile: "Preparing voice models…",
  connecting: "Connecting hands-free…",
};

/** What the dock shows in large type, and the line under it. */
function caption(
  phase: Phase,
  mode: Mode,
  talking: boolean,
  unsent: string,
): { text: string; muted: boolean; note: string; cancellable?: true } {
  const push = mode === "push";
  switch (phase.kind) {
    case "preparing": {
      const label = preparingLabels[phase.stage];
      const firstTime = phase.stage === "build" || phase.stage === "download";
      return {
        text:
          phase.stage === "download" && phase.progress !== undefined
            ? `${label} ${Math.round(phase.progress * 100)}%`
            : label,
        muted: true,
        note: firstTime ? "First time only, this can take a few minutes." : "",
      };
    }
    case "failed":
      return { text: phase.message, muted: false, note: "Hands-free stopped." };
    case "pending":
      return {
        text: phase.text,
        muted: false,
        note: "Sending…",
        cancellable: true,
      };
    case "speaking":
      return { text: phase.text, muted: false, note: "Alex is speaking" };
  }
  if (talking || (phase.kind === "hearing" && phase.addressed)) {
    const heard =
      phase.kind === "hearing"
        ? [phase.carry, phase.partial].filter(Boolean).join(" ")
        : "";
    return heard
      ? { text: heard, muted: false, note: "" }
      : { text: "Listening…", muted: true, note: "" };
  }
  if (unsent)
    return { text: unsent, muted: false, note: "Not sent", cancellable: true };
  if (phase.kind === "working")
    return {
      text: "Working on it…",
      muted: true,
      note: push ? "Hold to steer" : "Say “Alex” to steer",
    };
  return {
    text: push ? "Hold the button and talk." : "Say “Alex” and what you need.",
    muted: true,
    note:
      phase.kind === "hearing" ? "Someone’s talking. Waiting for “Alex”." : "",
  };
}

type Action = "retry" | "hold" | "stop" | "tap" | undefined;

function hintFor(action: Action, phase: Phase, talking: boolean) {
  switch (action) {
    case "retry":
      return "Try again";
    case "stop":
      return "Tap to stop";
    case "tap":
      return talking
        ? "Listening. No need to say “Alex”."
        : "Say “Alex” or tap to talk";
    case "hold":
      return talking
        ? "Release to send"
        : phase.kind === "speaking"
          ? "Hold to interrupt"
          : phase.kind === "working"
            ? "Hold to steer"
            : "Hold to talk";
    default:
      return "";
  }
}

/** Replaces the message box while hands-free is on: live captions, one big Talk button, and the listening mode. */
export function HandsFreeDock(props: {
  phase: Phase;
  mode: Mode;
  talking: boolean;
  level: number;
  unsent: string;
  setMode: (mode: Mode) => void;
  talk: (on: boolean) => void;
  cancel: () => void;
  stopSpeaking: () => void;
  retry: () => void;
  typeInstead: () => void;
}) {
  const push = () => props.mode === "push";
  const speaking = () => props.phase.kind === "speaking";
  const working = () => props.phase.kind === "working" && !props.talking;
  const shown = createMemo(() =>
    caption(props.phase, props.mode, props.talking, props.unsent),
  );
  const action = (): Action =>
    props.phase.kind === "preparing"
      ? undefined
      : props.phase.kind === "failed"
        ? "retry"
        : push()
          ? "hold"
          : speaking()
            ? "stop"
            : "tap";
  const hint = () => hintFor(action(), props.phase, props.talking);
  const voiced = () => props.talking || props.phase.kind === "hearing";
  const ring = () => 1 + Math.min(1, props.level * 4) * 0.28;
  // Decided at each event: the handlers are bound once.
  const hold = (on: boolean) => {
    if (action() === "hold") props.talk(on);
  };
  const holdKey = (event: KeyboardEvent) =>
    action() === "hold" && (event.key === " " || event.key === "Enter");
  const pending = () =>
    props.phase.kind === "pending" ? props.phase.deadline : undefined;

  return (
    <section
      aria-label="Hands-free"
      class="pt-3 text-center transition-[opacity,translate] duration-200 ease-out starting:opacity-0 motion-safe:starting:translate-y-1"
    >
      <div
        role="status"
        aria-live="polite"
        class="flex min-h-24 flex-col justify-end gap-1.5 px-2"
      >
        <p
          class={[
            "max-h-32 overflow-y-auto text-base text-balance wrap-anywhere",
            shown().muted
              ? "text-muted-foreground"
              : "font-medium text-foreground",
          ]}
        >
          {shown().text}
        </p>
        <Show when={shown().note}>
          <p class="text-xs text-muted-foreground">{shown().note}</p>
        </Show>
      </div>
      <Show when={shown().cancellable}>
        <Button
          variant="ghost"
          size="sm"
          class="mt-1 text-link"
          onClick={() => props.cancel()}
        >
          Cancel
        </Button>
      </Show>
      {/* Remounted for each pending utterance, so the countdown starts full. */}
      <Show when={pending()} keyed>
        <div
          aria-hidden="true"
          class="mx-auto mt-1 h-0.5 w-32 origin-left scale-x-0 rounded-full bg-ring motion-safe:transition-[scale] motion-safe:duration-1500 motion-safe:ease-linear motion-safe:starting:scale-x-100 rtl:origin-right"
        />
      </Show>
      <div class="mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <Button
          variant="secondary"
          class="h-auto min-h-11 flex-col items-start gap-0 justify-self-start px-3 py-1 text-start leading-tight"
          aria-label={
            push()
              ? "Push to talk. Switch to wake word."
              : "Wake word. Switch to push to talk."
          }
          onClick={() => props.setMode(push() ? "wake" : "push")}
        >
          <span class="text-xs font-normal text-muted-foreground">
            {push() ? "Talk with" : "Listening for"}
          </span>
          {push() ? "Push to talk" : "“Alex”"}
        </Button>
        <button
          type="button"
          disabled={!action()}
          aria-label={hint() || "Hands-free is starting"}
          aria-pressed={
            action() === "hold" || action() === "tap"
              ? props.talking
                ? "true"
                : "false"
              : undefined
          }
          class={[
            "relative grid size-18 cursor-default touch-none place-items-center rounded-full outline-none select-none [-webkit-tap-highlight-color:transparent] [-webkit-touch-callout:none]",
            "transition-press focus-visible:ring-3 focus-visible:ring-ring/30 motion-safe:active:not-disabled:scale-97 disabled:opacity-50",
            props.talking
              ? "bg-primary text-primary-foreground motion-safe:scale-97"
              : speaking()
                ? "bg-foreground text-background"
                : "bg-secondary text-secondary-foreground",
          ]}
          onClick={() => {
            const now = action();
            if (now === "retry") props.retry();
            else if (now === "stop") props.stopSpeaking();
            else if (now === "tap") props.talk(!props.talking);
          }}
          onPointerDown={(event: PointerEvent) => {
            if (action() !== "hold" || event.button !== 0) return;
            (event.currentTarget as HTMLElement).setPointerCapture?.(
              event.pointerId,
            );
            props.talk(true);
          }}
          onPointerUp={() => hold(false)}
          onPointerCancel={() => hold(false)}
          onLostPointerCapture={() => hold(false)}
          onKeyDown={(event: KeyboardEvent) => {
            if (!holdKey(event)) return;
            event.preventDefault();
            if (!event.repeat) props.talk(true);
          }}
          onKeyUp={(event: KeyboardEvent) => {
            if (holdKey(event)) hold(false);
          }}
          onBlur={() => hold(false)}
          onContextMenu={(event: MouseEvent) => event.preventDefault()}
        >
          <span
            aria-hidden="true"
            class={[
              "pointer-events-none absolute -inset-1.5 rounded-full border-2 transition-[transform,opacity] duration-100 ease-linear",
              working()
                ? "border-transparent border-t-ring motion-safe:animate-spin motion-reduce:border-ring"
                : "border-ring/55",
            ]}
            style={
              working()
                ? undefined
                : {
                    transform: `scale(${voiced() ? ring() : 1})`,
                    opacity: voiced() ? 1 : 0.35,
                  }
            }
          />
          <Switch fallback={<Mic class="size-6" />}>
            <Match when={action() === "retry"}>
              <RotateCcw class="size-6" />
            </Match>
            <Match when={speaking()}>
              <Square class="size-5 fill-current" />
            </Match>
          </Switch>
        </button>
        <IconButton
          label="Type instead"
          side="top"
          class="justify-self-end"
          onClick={() => props.typeInstead()}
        >
          <Keyboard />
        </IconButton>
      </div>
      <p aria-hidden="true" class="mt-2 min-h-5 text-xs text-muted-foreground">
        {hint()}
      </p>
    </section>
  );
}
