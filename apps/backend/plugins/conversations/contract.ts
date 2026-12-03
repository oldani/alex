import {
  local,
  remote,
  method,
  queries,
  obj,
  str,
  int,
  bool,
  arr,
  opt,
  oneOf,
  nullable,
  serverHost,
  listOf,
  thinkingSchema,
  modelSchema,
  contentSchema,
  conversationSummarySchema,
  metaFields,
  metaSchema,
  newWorktreeSchema,
  type Static,
  requestIdSchema,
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
  requestId: requestIdSchema,
  /** Starts the conversation in a new git worktree of the project; absent, it works in the project folder. */
  worktree: opt(newWorktreeSchema),
  /**
   * Works in conversation `conversation`'s folder, and in its worktree if it has one; excludes `worktree`. That
   * conversation must be in project `projectId`.
   */
  checkout: opt(obj({ conversation: idSchema })),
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
};
export const projectsSchema = arr(nullable(str()), { maxItems: 500 });
const byProject = obj({ projects: projectsSchema });
export const Catalog = local("alex.catalog", {
  version: 4,
  params: {},
  members: {
    ...methods,
    rows: queries(catalogSchema, {
      recent: byProject,
      one: obj({ id: idSchema }),
    }),
    summaries: queries(conversationSummarySchema, {
      recent: obj({ projects: opt(projectsSchema) }),
    }),
    /** Whether row `id` exists and was created by request `requestId`. */
    owns: method(obj({ id: idSchema, requestId: str() }), bool()),
    /** A worker's start data; a missing row is `conversation_deleted`. */
    meta: method(obj({ id: idSchema }), metaSchema),
    report: method(obj({ id: str(), generation: int(), change: reportSchema })),
  },
});
/** What the `owner` tick gives `Conversations`. */
export const CONVERSATIONS_OWNER = [
  "create",
  "rename",
  "settle",
  "deleteSettled",
  "markRead",
  "retryWorker",
  "get",
] as const;
export const Conversations = remote("alex.conversations", {
  // 4: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 4,
  params: {},
  hostAddress: serverHost,
  methods: { ...methods, report: method(reportSchema) },
  ticks: {
    owner: { gives: CONVERSATIONS_OWNER },
    worker: { gives: ["report"] },
  },
});
/** The loaded portion of one browser tab's sidebar, in newest activity order. */
export const ConversationListView = remote("alex.conversation-list", {
  // 2: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 2,
  // Chord address params are scalars; the project scope is an encoded array.
  params: { view: idSchema, scope: str({ max: 32_000 }) },
  hostAddress: serverHost,
  state: { list: listOf(catalogSchema) },
  methods: { loadOlder: method() },
});
/** The selected row, independent of which sidebar pages or project filters are loaded. */
export const ConversationRow = remote("alex.conversation-row", {
  // 2: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 2,
  params: { id: idSchema },
  hostAddress: serverHost,
  state: { row: nullable(catalogSchema) },
});
