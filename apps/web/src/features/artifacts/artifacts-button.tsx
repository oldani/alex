import { useEffect } from "react";
import { Shapes } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePanel } from "@/lib/panel";
import { useArtifacts } from "./use-artifacts";

/** Opens the artifact list, or closes the artifacts panel. Shown once the conversation has an artifact. */
export function ArtifactsButton() {
  const { panel, open, leave } = usePanel();
  const count = useArtifacts().shown.length;
  const shown = panel?.view === "artifacts" || panel?.view === "artifact";
  useEffect(() => {
    // The panel's code loads in the background, so the first open is instant too.
    if (count) void import("./artifact-panel");
  }, [count]);
  if (!count) return null;
  return (
    <Button
      variant="ghost"
      size="icon"
      className="relative aria-pressed:bg-muted max-md:size-11"
      aria-label={`Artifacts, ${count}`}
      aria-pressed={shown}
      onClick={() => (shown ? leave(null) : open({ view: "artifacts" }))}
    >
      <Shapes className="size-4.5" />
      <span
        aria-hidden
        className="pointer-events-none absolute -end-1 -top-1 min-w-4 rounded-full bg-primary px-1 text-center text-[10px] leading-4 font-medium text-primary-foreground tabular-nums ring-2 ring-background max-md:end-0 max-md:top-0"
      >
        {count > 99 ? "99+" : count}
      </span>
    </Button>
  );
}
