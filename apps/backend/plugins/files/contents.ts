import type { Side } from "./contract.ts";
import type { SnapshotStore } from "./store.ts";
import { MAX_FILE_BYTES, textSide } from "./paths.ts";
export async function treeSide(
  store: NonNullable<SnapshotStore>,
  tree: string,
  path: string,
): Promise<Side> {
  const object = `${tree}:${store.prefix}${path}`;
  const size = await store.git(["cat-file", "-s", object]);
  if (size.code) {
    const listing = await store.git([
      "ls-tree",
      "-z",
      tree,
      "--",
      `:(literal)${store.prefix}${path}`,
    ]);
    return {
      kind: listing.code || listing.stdout.length ? "unavailable" : "missing",
    };
  }
  const bytes = Number(size.stdout.toString().trim());
  if (bytes > MAX_FILE_BYTES) return { kind: "tooLarge", size: bytes };
  const result = await store.git(["cat-file", "blob", object]);
  return result.code ? { kind: "unavailable" } : textSide(result.stdout);
}
