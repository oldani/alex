import { str } from "@earendil-works/chord";
import type { ProjectId } from "#src/hosts/identities.ts";
import {
  obj,
  arr,
  union,
  lit,
  bool,
  oneOf,
  nullable,
  type Static,
} from "@earendil-works/pi-schema";
import { ModelThinkingLevelSchema } from "@earendil-works/pi-ai/providers/model-schema";
export const modelSchema = obj({
  provider: str({ min: 1 }),
  modelId: str({ min: 1 }),
});
export const contentSchema = union([
  str({ min: 1, max: 1_000_000 }),
  arr(
    union([
      obj({ type: lit("text"), text: str() }),
      obj({ type: lit("image"), data: str(), mimeType: str() }),
    ]),
    { minItems: 1 },
  ),
]);
/** A conversation's metadata: the worker document's fields, mirrored by the server catalog's row. */
export const metaFields = {
  title: str(),
  titleSource: oneOf(["auto", "user"]),
  settled: bool(),
  model: modelSchema,
  thinking: ModelThinkingLevelSchema,
  cwd: str(),
  projectId: nullable(str<ProjectId>()),
  scratch: bool(),
};
/** The catalog fields used to find and open a conversation. */
export const conversationSummarySchema = obj({
  id: str(),
  title: metaFields.title,
  projectId: metaFields.projectId,
});
export const metaSchema = obj(metaFields);
export type ChatMeta = Static<typeof metaSchema>;
/** The text parts of a message's content, joined by newlines. */
export function textOf(
  content:
    | string
    | readonly ({ type: "text"; text: string } | { type: string })[],
): string {
  return typeof content === "string"
    ? content
    : content
        .flatMap((p) => (p.type === "text" && "text" in p ? [p.text] : []))
        .join("\n");
}
/** What a new conversation's worktree starts from: a base ref, and the new git branch's name. */
export const newWorktreeSchema = obj({
  base: str({ min: 1 }),
  branch: str({ min: 1, max: 200 }),
});
export type NewWorktree = Static<typeof newWorktreeSchema>;
