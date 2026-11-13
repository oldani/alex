import { parseDiffFromFile } from "@pierre/diffs";
import type { FileDiff } from "@plugins/files/contract";
export function diffData(file: FileDiff) {
  return parseDiffFromFile(
    file.old.kind === "text"
      ? { name: file.path, contents: file.old.text }
      : null,
    file.new.kind === "text"
      ? { name: file.path, contents: file.new.text }
      : null,
  );
}
export function diffCounts(file: FileDiff) {
  if (file.old.kind !== "text" && file.new.kind !== "text")
    return { additions: 0, deletions: 0 };
  return diffData(file).hunks.reduce(
    (n, h) => ({
      additions: n.additions + h.additionLines,
      deletions: n.deletions + h.deletionLines,
    }),
    { additions: 0, deletions: 0 },
  );
}
