import { File, PatchDiff } from "@pierre/diffs/react";
import { useMemo } from "react";
import { PierreProvider, useDiffOptions } from "./pierre";
export default function ToolDiff(
  props:
    | { kind: "patch"; patch: string }
    | { kind: "file"; path: string; content: string },
) {
  const options = useDiffOptions();
  const file = useMemo(
    () =>
      props.kind === "file"
        ? { name: props.path, contents: props.content }
        : undefined,
    [props],
  );
  return (
    <PierreProvider>
      <div className="max-h-[60vh] overflow-auto overscroll-contain">
        {props.kind === "patch" ? (
          <PatchDiff patch={props.patch} options={options} />
        ) : (
          file && <File file={file} options={options} />
        )}
      </div>
    </PierreProvider>
  );
}
