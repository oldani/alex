import { useEffect } from "react";
import { FolderTree, GitCompareArrows } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useConversationFiles } from "./use-conversation-files";
import { isFilesView, usePanel } from "@/lib/panel";
/** Files and Changes: each opens its view, or closes the panel when that view is open. */
export function PanelButtons() {
  const { panel, open, leave } = usePanel();
  const shown =
    panel && isFilesView(panel)
      ? panel.view === "files"
        ? "files"
        : "changes"
      : null;
  const count = useConversationFiles().changes.length;
  useEffect(() => {
    // The panel's code loads in the background, so the first open is instant too.
    void import("./files-panel");
  }, []);
  const toggle = (view: "files" | "changes") =>
    shown === view ? leave(null) : open({ view });
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="aria-pressed:bg-muted max-md:size-11"
        aria-label="Files"
        aria-pressed={shown === "files"}
        onClick={() => toggle("files")}
      >
        <FolderTree className="size-4.5" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="relative aria-pressed:bg-muted max-md:size-11"
        aria-label={count ? `Changes, ${count} uncommitted` : "Changes"}
        aria-pressed={shown === "changes"}
        onClick={() => toggle("changes")}
      >
        <GitCompareArrows className="size-4.5" />
        {count > 0 && (
          <span
            aria-hidden
            className="pointer-events-none absolute -end-1 -top-1 min-w-4 rounded-full bg-primary px-1 text-center text-[10px] leading-4 font-medium text-primary-foreground tabular-nums ring-2 ring-background max-md:end-0 max-md:top-0"
          >
            {count > 99 ? "99+" : count}
          </span>
        )}
      </Button>
    </>
  );
}
