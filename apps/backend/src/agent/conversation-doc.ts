import { defineDoc } from "@earendil-works/pi-durable";
import {
  compile,
  obj,
  str,
  nullable,
  bool,
  num,
} from "@earendil-works/pi-schema";
const legacy = compile(
  obj({
    title: str(),
    projectId: nullable(str()),
    scratch: bool(),
    settled: bool(),
    deletedAt: nullable(num()),
    createdAt: num(),
  }),
);
export type AlexConversation = {
  title: string;
  titleSource: "auto" | "user";
  projectId: string | null;
  scratch: boolean;
  settled: boolean;
  deletedAt: number | null;
  createdAt: number;
  requestId?: string;
  titleAttempted?: boolean;
};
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
