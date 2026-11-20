import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { Phase } from "@/features/voice/machine";

function status(phase: Phase) {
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
      return "Listening";
    case "hearing":
      return "Listening…";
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
  level,
  unsent,
  off,
  cancel,
  stopSpeaking,
  retry,
}: {
  phase: Phase;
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
    <div className="relative mb-2 flex min-w-0 items-center gap-2 overflow-hidden rounded-xl border bg-muted/30 py-1 pe-1 ps-3">
      <div
        role="status"
        aria-live="polite"
        className="flex min-w-0 flex-1 flex-col items-start gap-1 py-1"
      >
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-1">
          <Badge variant="secondary" className="h-auto whitespace-normal">
            {status(phase)}
          </Badge>
          {(phase.kind === "listening" || phase.kind === "hearing") && (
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
      <div className="flex shrink-0 flex-wrap justify-end gap-1">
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
