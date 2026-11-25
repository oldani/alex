import type { ReviewComment } from "@plugins/chat/contract";
import type { Side } from "@plugins/files/contract";
import { anchor } from "./comments";
import type { FolderFilesState } from "./use-folder-files";

const textOf = (side: Side) => (side.kind === "text" ? side.text : undefined);
/**
 * The IDs of comments whose lines are gone from where they were made, read from the folder now. A comment whose source
 * can't be read counts as current: the quote still gives the agent its context.
 */
export async function outdatedComments(
  files: FolderFilesState,
  comments: readonly ReviewComment[],
): Promise<ReadonlySet<string>> {
  if (!files.ready) return new Set();
  const outdated = new Set<string>();
  await Promise.all(
    comments.map(async (comment) => {
      if (comment.commit) return;
      try {
        let text: string | undefined;
        if (comment.view === "file")
          text = textOf(await files.queries.read(comment.path).request());
        else {
          const diff = await files.queries
            .diff(comment.path, undefined, comment.stage ?? undefined)
            .request();
          text = textOf(comment.side === "deletions" ? diff.old : diff.new);
        }
        if (text === undefined || !anchor(comment, text))
          outdated.add(comment.id);
      } catch {
        // Unreadable: sent as it is.
      }
    }),
  );
  return outdated;
}
