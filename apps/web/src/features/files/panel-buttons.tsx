import { useLocation, useSearch } from "wouter";
import { FolderTree, GitCompareArrows } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useConversationFiles } from "./use-conversation-files";
import { changesPath, filesPath, parsePanelRoute } from "./routes";
/** Files and Changes: each opens its view, or closes the panel when that view is open. */
export function PanelButtons({ id }: { id: string }) {
  const [location, navigate] = useLocation(),
    search = useSearch();
  const route = parsePanelRoute(`${location}${search ? `?${search}` : ""}`);
  const open = route.panel
    ? route.view === "files"
      ? "files"
      : "changes"
    : null;
  const count = useConversationFiles(id, false).changes.length;
  const toggle = (view: "files" | "changes", path: string) =>
    navigate(open === view ? `/c/${encodeURIComponent(id)}` : path);
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="aria-pressed:bg-muted max-md:size-11"
        aria-label="Files"
        aria-pressed={open === "files"}
        onClick={() => toggle("files", filesPath(id))}
      >
        <FolderTree />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="relative aria-pressed:bg-muted max-md:size-11"
        aria-label={count ? `Changes, ${count} uncommitted` : "Changes"}
        aria-pressed={open === "changes"}
        onClick={() => toggle("changes", changesPath(id))}
      >
        <GitCompareArrows />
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
