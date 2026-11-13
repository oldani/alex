/** Count only hunk lines, not patch headers. pi edit emits ordinary unified patches. */
export function patchCounts(patch: string) {
  let additions = 0,
    deletions = 0,
    inHunk = false;
  for (const line of patch.split("\n")) {
    if (line.startsWith("@@")) {
      inHunk = true;
      continue;
    }
    if (
      line.startsWith("diff ") ||
      line.startsWith("--- ") ||
      line.startsWith("+++ ")
    ) {
      inHunk = false;
      continue;
    }
    if (inHunk && line.startsWith("+")) additions++;
    if (inHunk && line.startsWith("-")) deletions++;
  }
  return { additions, deletions };
}
