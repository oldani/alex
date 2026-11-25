import { errorMessage } from "@/lib/api";
import { useState } from "react";
import { useFolderFiles, useQuery } from "./use-folder-files";
import { usePanel } from "@/lib/panel";
import { ActionError, Failed, LoadingFiles, Stale } from "./changes";
import { PathTree, type RowMenu } from "./path-tree";
/** Every file in the folder, as a searchable tree. */
export default function AllFiles() {
  const data = useFolderFiles();
  const { open } = usePanel();
  const { value, error, retry } = useQuery(data.queries.files());
  const [failed, setFailed] = useState("");
  const menu: RowMenu = ({ kind, path }) => [
    ...(kind === "file"
      ? [
          {
            label: "Delete",
            destructive: true,
            onSelect: () => {
              setFailed("");
              data.actions
                .remove(path)
                .catch((e) => setFailed(errorMessage(e)));
            },
          },
        ]
      : []),
    {
      label: "Copy path",
      onSelect: () => void navigator.clipboard.writeText(path),
    },
  ];
  if (!value)
    return error ? <Failed error={error} retry={retry} /> : <LoadingFiles />;
  return (
    <div className="flex h-full min-h-0 flex-col">
      {failed && <ActionError error={failed} dismiss={() => setFailed("")} />}
      {error && <Stale error={error} retry={retry} />}
      {value.truncated && (
        <p className="p-3 text-xs">Showing the first 50,000 files.</p>
      )}
      <div className="min-h-0 flex-1">
        <PathTree
          paths={value.paths}
          memory={`${data.key}:files`}
          search
          menu={menu}
          onOpen={(path) => {
            data.prefetch(data.queries.read(path));
            open({ view: "files", path });
          }}
        />
      </div>
    </div>
  );
}
