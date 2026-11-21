import type { KeyboardEvent } from "react";
import { Keyboard, Mic, RotateCcw, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Mode, Phase } from "@/features/voice/machine";
import { cn } from "@/lib/utils";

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
  if (talking || (phase.kind === "hearing" && phase.addressed))
    return phase.kind === "hearing" && phase.carry
      ? { text: phase.carry, muted: false, note: "" }
      : { text: "Listening…", muted: true, note: "" };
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

/** Replaces the message box while hands-free is on: live captions, one big Talk button, and the listening mode. */
export function HandsFreeDock({
  phase,
  mode,
  talking,
  level,
  unsent,
  setMode,
  talk,
  cancel,
  stopSpeaking,
  retry,
  typeInstead,
}: {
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
  const push = mode === "push";
  const speaking = phase.kind === "speaking";
  const working = phase.kind === "working" && !talking;
  const shown = caption(phase, mode, talking, unsent);
  const action =
    phase.kind === "preparing"
      ? undefined
      : phase.kind === "failed"
        ? "retry"
        : push
          ? "hold"
          : speaking
            ? "stop"
            : "tap";
  const hint =
    action === "retry"
      ? "Try again"
      : action === "stop"
        ? "Tap to stop"
        : action === "tap"
          ? talking
            ? "Listening. No need to say “Alex”."
            : "Say “Alex” or tap to talk"
          : action === "hold"
            ? talking
              ? "Release to send"
              : speaking
                ? "Hold to interrupt"
                : phase.kind === "working"
                  ? "Hold to steer"
                  : "Hold to talk"
            : "";
  const voiced = talking || phase.kind === "hearing";
  const ring = 1 + Math.min(1, level * 4) * 0.28;
  const hold = (on: boolean) => {
    if (action === "hold") talk(on);
  };
  const holdKey = (event: KeyboardEvent) =>
    action === "hold" && (event.key === " " || event.key === "Enter");

  return (
    <section
      aria-label="Hands-free"
      className="mb-3 border-t pt-3 text-center duration-200 ease-out motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1"
    >
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-23 flex-col justify-end gap-1.5 px-2"
      >
        <p
          className={cn(
            "max-h-[4.1em] overflow-y-auto text-xl leading-snug font-medium tracking-tight text-balance wrap-anywhere",
            shown.muted && "text-lg font-normal text-muted-foreground",
          )}
        >
          {shown.text}
        </p>
        {shown.note && (
          <p className="text-sm text-muted-foreground">{shown.note}</p>
        )}
      </div>
      {shown.cancellable && (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="pointer-coarse:min-h-11"
          onClick={cancel}
        >
          Cancel
        </Button>
      )}
      {phase.kind === "pending" && (
        <div
          key={phase.deadline}
          aria-hidden="true"
          className="mx-auto h-0.5 w-30 origin-left rounded-full bg-primary motion-safe:animate-[voice-countdown_1.5s_linear_forwards]"
        />
      )}
      <div className="mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <Button
          type="button"
          variant="outline"
          className="h-auto min-h-11 flex-col items-start gap-0 justify-self-start rounded-xl px-3 py-1 text-start leading-tight"
          aria-label={
            push
              ? "Push to talk. Switch to wake word."
              : "Wake word. Switch to push to talk."
          }
          onClick={() => setMode(push ? "wake" : "push")}
        >
          <span className="text-xs font-normal text-muted-foreground">
            {push ? "Talk with" : "Listening for"}
          </span>
          {push ? "Push to talk" : "“Alex”"}
        </Button>
        <button
          type="button"
          disabled={!action}
          aria-label={hint || "Hands-free is starting"}
          aria-pressed={
            action === "hold" || action === "tap" ? talking : undefined
          }
          className={cn(
            "relative grid size-19 touch-none place-items-center rounded-full bg-secondary text-secondary-foreground outline-none transition-[background-color,color,scale] duration-150 ease-out select-none [-webkit-touch-callout:none] focus-visible:ring-3 focus-visible:ring-ring/30 active:scale-96 disabled:opacity-50",
            talking && "scale-96 bg-primary text-primary-foreground",
            speaking && "bg-foreground text-background",
          )}
          onClick={
            action === "retry"
              ? retry
              : action === "stop"
                ? stopSpeaking
                : action === "tap"
                  ? () => talk(!talking)
                  : undefined
          }
          onPointerDown={(event) => {
            if (action !== "hold" || event.button !== 0) return;
            event.currentTarget.setPointerCapture?.(event.pointerId);
            talk(true);
          }}
          onPointerUp={() => hold(false)}
          onPointerCancel={() => hold(false)}
          onLostPointerCapture={() => hold(false)}
          onKeyDown={(event) => {
            if (!holdKey(event)) return;
            event.preventDefault();
            if (!event.repeat) talk(true);
          }}
          onKeyUp={(event) => {
            if (holdKey(event)) hold(false);
          }}
          onBlur={() => hold(false)}
          onContextMenu={(event) => event.preventDefault()}
        >
          <span
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute -inset-1.5 rounded-full border-2 border-primary/55 transition-[transform,opacity] duration-100 ease-linear",
              working &&
                "border-transparent border-t-primary motion-safe:animate-spin motion-reduce:border-primary",
            )}
            style={
              working
                ? undefined
                : {
                    transform: `scale(${voiced ? ring : 1})`,
                    opacity: voiced ? 1 : 0.35,
                  }
            }
          />
          {action === "retry" ? (
            <RotateCcw className="size-6" />
          ) : speaking ? (
            <Square className="size-5 fill-current" />
          ) : (
            <Mic className="size-6" />
          )}
        </button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="justify-self-end pointer-coarse:size-11"
          aria-label="Type instead"
          title="Type instead"
          onClick={typeInstead}
        >
          <Keyboard className="size-5" />
        </Button>
      </div>
      <p
        aria-hidden="true"
        className="mt-2 min-h-5 text-sm text-muted-foreground"
      >
        {hint}
      </p>
    </section>
  );
}
