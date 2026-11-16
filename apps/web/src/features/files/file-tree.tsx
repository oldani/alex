import { useCallback } from "react";
import { useLocation } from "wouter";
import type { ConversationFilesState } from "./use-conversation-files";
import { filesPath } from "./routes";
import { Failed, LoadingFiles } from "./changes";
import { PathTree } from "./path-tree";
import { useLoad } from "./use-load";
/** Every file in the folder, as a searchable tree; refreshes keep its open folders. */
export default function AllFiles({
  data,
  id,
}: {
  data: ConversationFilesState;
  id: string;
}) {
  const [, navigate] = useLocation();
  const { files, revision } = data;
  const { value, error, retry } = useLoad(
    useCallback(() => {
      void revision;
      return files();
    }, [files, revision]),
  );
  if (error && !value) return <Failed error={error} retry={retry} />;
  if (!value) return <LoadingFiles />;
  return (
    <div className="flex h-full min-h-0 flex-col">
      {value.truncated && (
        <p className="p-3 text-xs">Showing the first 50,000 files.</p>
      )}
      <div className="min-h-0 flex-1">
        <PathTree
          paths={value.paths}
          search
          onOpen={(path) => navigate(filesPath(id, path))}
        />
      </div>
    </div>
  );
}
