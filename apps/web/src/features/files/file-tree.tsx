import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { FileTree, useFileTree } from "@pierre/trees/react";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { errorMessage } from "@/lib/api";
import type { ConversationFilesState } from "./use-conversation-files";
import { filesPath } from "./routes";
import { LoadingFiles } from "./changes";
function Tree({
  paths,
  data,
  id,
  mobile,
}: {
  paths: string[];
  data: ConversationFilesState;
  id: string;
  mobile: boolean;
}) {
  const [, navigate] = useLocation();
  const { model } = useFileTree({
    paths,
    search: true,
    initialExpansion: "closed",
    itemHeight: mobile ? 44 : 28,
    onSelectionChange: (paths) => {
      const path = paths[0];
      if (path && !path.endsWith("/")) navigate(filesPath(id, path));
    },
  });
  useEffect(() => {
    model.resetPaths(paths);
  }, [model, paths]);
  useEffect(() => {
    model.setGitStatus(
      // Pierre has no conflict status.
      data.changes.map((f) => ({
        path: f.path,
        status: f.status === "conflicted" ? "modified" : f.status,
      })),
    );
  }, [model, data.changes]);
  return (
    <FileTree
      model={model}
      className="h-full min-h-0"
      style={{ colorScheme: "inherit" }}
    />
  );
}
export default function AllFiles({
  data,
  id,
}: {
  data: ConversationFilesState;
  id: string;
}) {
  const mobile = useIsMobile();
  const [listing, setListing] = useState<{
    paths: string[];
    truncated: boolean;
  }>();
  const [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  const key = `${data.revision}:${retry}`;
  useEffect(() => {
    let current = true;
    void key;
    setError("");
    void data.files().then(
      (r) => {
        if (current) setListing(r);
      },
      (e) => {
        if (current) setError(errorMessage(e));
      },
    );
    return () => {
      current = false;
    };
  }, [data.files, key]);
  if (error)
    return (
      <div role="alert" className="p-4">
        <p>{error}</p>
        <Button onClick={() => setRetry((n) => n + 1)}>Try again</Button>
      </div>
    );
  if (!listing) return <LoadingFiles />;
  return (
    <div className="flex h-full min-h-0 flex-col">
      {listing.truncated && (
        <p className="p-3 text-xs">Showing the first 50,000 files.</p>
      )}
      <div className="min-h-0 flex-1">
        <Tree
          key={String(mobile)}
          mobile={mobile}
          paths={listing.paths}
          data={data}
          id={id}
        />
      </div>
    </div>
  );
}
