import { defineDoc } from "@earendil-works/pi-durable";
import {
  bool,
  compile,
  nullable,
  num,
  obj,
  oneOf,
  opt,
  str,
  type Static,
} from "@earendil-works/pi-schema";

const v1 = {
  title: str(),
  projectId: nullable(str()),
  scratch: bool(),
  settled: bool(),
  deletedAt: nullable(num()),
  createdAt: num(),
};
const v2 = obj({
  ...v1,
  titleSource: oneOf(["auto", "user"]),
  /** The creating request, for retries after a restart. */
  requestId: opt(str()),
  titleAttempted: opt(bool()),
});
const legacy = compile(obj(v1));
export type AlexConversation = Static<typeof v2>;
export const AlexConversationDoc = defineDoc<AlexConversation>({
  kind: "alex.conversation",
  version: 2,
  scope: "conversation",
  history: "latest",
  fork: "current",
  initial: () => ({
    title: "",
    titleSource: "auto",
    projectId: null,
    scratch: false,
    settled: false,
    deletedAt: null,
    createdAt: 0,
  }),
  migrate(value, fromVersion) {
    if (fromVersion !== 1 || !legacy.check(value))
      throw new Error("Invalid Alex conversation document");
    return { ...value, titleSource: "auto" };
  },
  checkpointWhen: () => true,
});

/** The text parts of user content, for titles and previews. */
export function textOf(
  content:
    | string
    | readonly ({ type: "text"; text: string } | { type: string })[],
): string {
  return typeof content === "string"
    ? content
    : content
        .flatMap((part) =>
          part.type === "text" && "text" in part ? [part.text] : [],
        )
        .join("\n");
}
