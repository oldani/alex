import { writeFile } from "node:fs/promises";

/**
 * Writes `content(attempt)` to `path` until `marked()` holds: a file watcher that started just before can miss the
 * first change.
 */
export async function writeUntilMarked(
  path: string,
  content: (attempt: number) => string,
  marked: () => boolean,
) {
  for (let attempt = 0; attempt < 20; attempt++) {
    await writeFile(path, content(attempt));
    for (let waited = 0; waited < 1000; waited += 25) {
      if (marked()) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
  throw new Error(`No watcher marked ${path}`);
}
