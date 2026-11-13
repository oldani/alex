import { useLocation } from "wouter";
import { FolderTree } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useConversationFiles } from "./use-conversation-files";
import { filesPath } from "./routes";
export function FilesButton({ id }: { id: string }) {
  const data = useConversationFiles(id, false);
  const [, navigate] = useLocation();
  return (
    <Button
      variant="ghost"
      className="min-h-11"
      aria-label={`Files, ${data.changes.length} changed`}
      onClick={() => navigate(filesPath(id))}
    >
      <FolderTree data-icon="inline-start" />
      <span className="hidden sm:inline">Files</span>
      {data.changes.length > 0 && (
        <Badge variant="secondary">{data.changes.length}</Badge>
      )}
    </Button>
  );
}
