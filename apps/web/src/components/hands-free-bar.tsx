import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { Mode, Phase } from "@/features/voice/machine";

const modes: Array<[Mode, string]> = [
  ["wake", "Wake word"],
  ["push", "Push to talk"],
];

function status(phase: Phase, mode: Mode, talking: boolean) {
  const idle = mode === "wake" ? "Say “Alex…”" : "Ready";
  if (talking && phase.kind !== "preparing" && phase.kind !== "failed")
    return "Listening…";
  switch (phase.kind) {
    case "preparing": {
      const labels = {
        build: "Building the voice helper…",
        download: "Downloading voice models…",
        compile: "Preparing voice models…",
        connecting: "Connecting hands-free…",
      };
      const label = labels[phase.stage];
      return phase.stage === "download" && phase.progress !== undefined
        ? `${label} ${Math.round(phase.progress * 100)}%`
        : label;
    }
    case "listening":
      return idle;
    case "hearing":
      return phase.addressed ? "Listening…" : idle;
    case "pending":
      return "Sending…";
    case "working":
      return "Agent working…";
    case "speaking":
      return "Speaking…";
    case "failed":
      return "Hands-free";
  }
}

export function HandsFreeBar({
  phase,
  mode,
  talking,
  setMode,
  talk,
  level,
  unsent,
  off,
  cancel,
  stopSpeaking,
  retry,
}: {
  phase: Phase;
  mode: Mode;
  talking: boolean;
  setMode: (mode: Mode) => void;
  talk: (on: boolean) => void;
  level: number;
  unsent: string;
  off: () => void;
  cancel: () => void;
  stopSpeaking: () => void;
  retry: () => void;
}) {
  const firstTime =
    phase.kind === "preparing" &&
    (phase.stage === "build" || phase.stage === "download");
  const actions: Array<[string, () => void]> = [];
  switch (phase.kind) {
    case "pending":
      actions.push(["Cancel", cancel]);
      break;
    case "speaking":
      actions.push(["Stop", stopSpeaking]);
      break;
    case "failed":
      actions.push(["Try again", retry], ["Off", off]);
      break;
    default:
      if (unsent) actions.push(["Cancel", cancel]);
      actions.push(["Off", off]);
  }
  return (
    <div className="relative mb-2 flex min-w-0 flex-wrap items-center gap-x-2 overflow-hidden rounded-xl border bg-muted/30 py-1 pe-1 ps-3">
      <div
        role="status"
        aria-live="polite"
        className="flex min-w-48 flex-1 flex-col items-start gap-1 py-1"
      >
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-1">
          <Badge variant="secondary" className="h-auto whitespace-normal">
            {status(phase, mode, talking)}
          </Badge>
          {(mode === "push"
            ? talking
            : phase.kind === "listening" || phase.kind === "hearing") && (
            <progress
              aria-hidden="true"
              className="h-1.5 w-16 accent-foreground"
              max={1}
              value={Math.min(1, level * 4)}
            />
          )}
        </div>
        {firstTime && (
          <p className="text-sm text-muted-foreground">
            First time only, this can take a few minutes.
          </p>
        )}
        {phase.kind === "failed" && (
          <p className="max-h-28 overflow-y-auto wrap-anywhere text-sm">
            {phase.message}
          </p>
        )}
        {phase.kind === "pending" ? (
          <p className="max-h-24 overflow-y-auto wrap-anywhere text-base">
            {phase.text}
          </p>
        ) : unsent ? (
          <p className="max-h-24 overflow-y-auto wrap-anywhere text-sm">
            <strong>Not sent:</strong> {unsent}
          </p>
        ) : null}
      </div>
      <div className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-1">
        {mode === "push" &&
          phase.kind !== "preparing" &&
          phase.kind !== "failed" && (
            <Button
              type="button"
              variant={talking ? "default" : "secondary"}
              size="sm"
              className="touch-none pointer-coarse:min-h-11"
              aria-pressed={talking}
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                event.currentTarget.setPointerCapture?.(event.pointerId);
                talk(true);
              }}
              onPointerUp={() => talk(false)}
              onPointerCancel={() => talk(false)}
              onLostPointerCapture={() => talk(false)}
              onKeyDown={(event) => {
                if (
                  (event.key === " " || event.key === "Enter") &&
                  !event.repeat
                ) {
                  event.preventDefault();
                  talk(true);
                }
              }}
              onKeyUp={(event) => {
                if (event.key === " " || event.key === "Enter") talk(false);
              }}
              onBlur={() => talk(false)}
              onContextMenu={(event) => event.preventDefault()}
            >
              {talking ? "Release to send" : "Hold to talk"}
            </Button>
          )}
        {phase.kind !== "failed" && (
          <ToggleGroup
            aria-label="How to talk"
            size="sm"
            spacing={0}
            variant="outline"
            value={[mode]}
            onValueChange={([next]) => {
              if (next === "wake" || next === "push") setMode(next);
            }}
          >
            {modes.map(([value, label]) => (
              <ToggleGroupItem
                key={value}
                value={value}
                className="pointer-coarse:min-h-11"
              >
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
        {actions.map(([label, action]) => (
          <Button
            key={label}
            type="button"
            variant="ghost"
            size="sm"
            className="pointer-coarse:min-h-11"
            onClick={action}
          >
            {label}
          </Button>
        ))}
      </div>
      {phase.kind === "pending" && (
        <div
          key={phase.deadline}
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-primary/50 motion-safe:animate-[voice-countdown_1.5s_linear_forwards]"
        />
      )}
    </div>
  );
}
