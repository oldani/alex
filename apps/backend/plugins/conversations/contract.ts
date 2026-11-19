import {
  local,
  remote,
  method,
  obj,
  str,
  int,
  bool,
  arr,
  opt,
  oneOf,
  nullable,
  serverHost,
  thinkingSchema,
  modelSchema,
  contentSchema,
  metaFields,
  metaSchema,
  newWorktreeSchema,
  type Static,
} from "@alex/app/v1";
export const idSchema = str({
  pattern:
    "^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
});
export const catalogSchema = obj({
  id: idSchema,
  ...metaFields,
  createdAt: int(),
  updatedAt: int(),
  lastAnswer: int(),
  readThrough: int(),
});
export type CatalogRow = Static<typeof catalogSchema>;
/** A worker's report on its own conversation; the conversation and generation come from its principal. */
export const reportSchema = obj({
  title: opt(str()),
  titleSource: opt(oneOf(["auto", "user"])),
  model: opt(modelSchema),
  thinking: opt(thinkingSchema),
  settled: opt(bool()),
  updatedAt: opt(int()),
  lastAnswer: opt(int()),
});
export type CatalogReport = Static<typeof reportSchema>;
export const createSchema = obj({
  /** Chosen by the page (a UUIDv7): a retry with the same `requestId` answers the same conversation. */
  id: idSchema,
  projectId: nullable(str()),
  model: modelSchema,
  thinking: thinkingSchema,
  content: contentSchema,
  requestId: str({ min: 1, max: 200 }),
  /** Starts the conversation in a new git worktree of the project; absent, it works in the project folder. */
  worktree: opt(newWorktreeSchema),
});
export type CreateInput = Static<typeof createSchema>;
const methods = {
  create: method(
    createSchema,
    obj({ conversationId: idSchema, submissionId: str() }),
  ),
  rename: method(
    obj({ id: idSchema, title: str({ min: 1, max: 160, pattern: "\\S" }) }),
  ),
  settle: method(obj({ id: idSchema, settled: bool() })),
  deleteSettled: method(obj({}), obj({ deleted: int({ min: 0 }) })),
  /** Marks the conversation read through entry `through` (the newest the page showed); never moves back. */
  markRead: method(obj({ id: idSchema, through: int({ min: 0 }) })),
  retryWorker: method(obj({ id: idSchema })),
  /** Any row, also one older than the live list's; a missing row is `conversation_not_found`. */
  get: method(obj({ id: idSchema }), catalogSchema),
  page: method(
    obj({ after: opt(str()) }),
    obj({ items: arr(catalogSchema), next: opt(str()) }),
  ),
};
export const Catalog = local("alex.catalog", {
  version: 1,
  params: {},
  members: {
    list: arr(catalogSchema),
    ...methods,
    /** A worker's start data; a missing row is `conversation_deleted`. */
    meta: method(obj({ id: idSchema }), metaSchema),
    report: method(obj({ id: str(), generation: int(), change: reportSchema })),
  },
});
export const Conversations = remote("alex.conversations", {
  version: 1,
  params: {},
  hostAddress: serverHost,
  variants: {
    owner: { state: { list: arr(catalogSchema) }, methods },
    worker: { methods: { report: method(reportSchema) } },
  },
});
