import { Link } from "wouter";
import type { FileDiff } from "@plugins/files/contract";
import { filePath, viewQuery } from "./routes";
import { diffCounts } from "./diff-data";
export default function TurnSummary({
  files,
  id,
  turn,
  more,
}: {
  files: FileDiff[];
  id: string;
  turn: string;
  more: string[];
}) {
  return (
    <>
      {files.map((file) => {
        const counts = diffCounts(file);
        return (
          <Link
            key={file.path}
            className="flex min-h-11 items-center justify-between gap-3"
            href={filePath(id, file.path) + viewQuery({ kind: "turn", turn })}
          >
            <span className="truncate underline" title={file.path}>
              {file.path}
            </span>
            <span className="shrink-0 font-mono text-xs">
              +{counts.additions} −{counts.deletions}
            </span>
          </Link>
        );
      })}
      {more.map((path) => (
        <Link
          key={path}
          className="min-h-11 content-center truncate underline"
          href={filePath(id, path) + viewQuery({ kind: "turn", turn })}
        >
          {path}
        </Link>
      ))}
    </>
  );
}
