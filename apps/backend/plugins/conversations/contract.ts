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
  nullable,
  oneOf,
  serverHost,
  thinkingSchema,
  type Static,
} from "@alex/app/v1";
import { modelSchema, contentSchema } from "@alex/app/v1";
export const idSchema = str({
  pattern:
    "^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
});
export const catalogSchema = obj({
  id: idSchema,
  title: str(),
  titleSource: oneOf(["auto", "user"]),
  projectId: nullable(str()),
  cwd: str(),
  scratch: bool(),
  model: modelSchema,
  thinking: thinkingSchema,
  settled: bool(),
  createdAt: int(),
  updatedAt: int(),
  lastAnswer: int(),
  readThrough: int(),
});
export type CatalogRow = Static<typeof catalogSchema>;
export type ConversationSummary = Pick<
  CatalogRow,
  "id" | "title" | "projectId" | "createdAt" | "updatedAt"
> & { status: "working" | "waiting" | "settled" };
export const reportSchema = obj({
  id: idSchema,
  generation: int(),
  title: opt(str()),
  titleSource: opt(oneOf(["auto", "user"])),
  model: opt(modelSchema),
  thinking: opt(thinkingSchema),
  settled: opt(bool()),
  updatedAt: opt(int()),
  lastAnswer: opt(int()),
});
const methods = {
  create: method(
    obj({
      id: opt(idSchema),
      projectId: nullable(str()),
      model: modelSchema,
      thinking: thinkingSchema,
      content: contentSchema,
      requestId: str({ min: 1, max: 200 }),
    }),
    obj({ conversationId: idSchema }),
  ),
  rename: method(
    obj({ id: idSchema, title: str({ min: 1, max: 160, pattern: "\\S" }) }),
  ),
  settle: method(obj({ id: idSchema, settled: bool() })),
  delete: method(obj({ id: idSchema })),
  retryWorker: method(obj({ id: idSchema })),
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
    row: method(obj({ id: idSchema }), catalogSchema),
    report: method(reportSchema),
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
