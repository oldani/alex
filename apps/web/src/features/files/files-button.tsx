import { useLocation } from "wouter";
import { FolderTree } from "lucide-react";
import { Button } from "@/components/ui/button";
import { filesPath } from "./routes";
export function FilesButton({ id }: { id: string }) {
  const [, navigate] = useLocation();
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Files"
      onClick={() => navigate(filesPath(id))}
    >
      <FolderTree />
    </Button>
  );
}
