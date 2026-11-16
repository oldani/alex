import { useConversationFiles, useQuery } from "./use-conversation-files";
import { usePanel } from "./panel";
import { Failed, LoadingFiles } from "./changes";
import { PathTree } from "./path-tree";
/** Every file in the folder, as a searchable tree. */
export default function AllFiles() {
  const data = useConversationFiles();
  const { open } = usePanel();
  const { value, error, retry } = useQuery(data.queries.files());
  if (error) return <Failed error={error} retry={retry} />;
  if (!value) return <LoadingFiles />;
  return (
    <div className="flex h-full min-h-0 flex-col">
      {value.truncated && (
        <p className="p-3 text-xs">Showing the first 50,000 files.</p>
      )}
      <div className="min-h-0 flex-1">
        <PathTree
          paths={value.paths}
          memory={`${data.id}:files`}
          search
          onOpen={(path) => {
            data.prefetch(data.queries.read(path));
            open({ view: "files", path });
          }}
        />
      </div>
    </div>
  );
}
