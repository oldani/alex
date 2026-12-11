import {
  arr,
  bool,
  num,
  obj,
  oneOf,
  opt,
  str,
  remote,
  local,
  method,
  serverHost,
  conversationHost,
  fileSearch,
  type Static,
  type ConversationId,
  type ProjectId,
} from "@alex/app/v1";
const scope = oneOf(["global", "project"]);
const resourcesSchema = obj({
  contextFiles: arr(
    obj({ path: str(), displayPath: str(), scope, bytes: num() }),
  ),
  skills: arr(
    obj({
      name: str(),
      description: str(),
      path: str(),
      scope,
      modelInvocable: bool(),
    }),
  ),
  templates: arr(
    obj({
      name: str(),
      description: str(),
      argumentHint: opt(str()),
      scope,
    }),
  ),
  diagnostics: arr(obj({ path: str(), message: str() })),
});

export type ResourceSource =
  | { conversationId: string }
  | { projectId?: ProjectId };
export type ResourceSummary = Static<typeof resourcesSchema>;
const list = method(obj({ projectId: opt(str<ProjectId>()) }), resourcesSchema);
export const ResourceData = local("alex.resource-data", {
  version: 1,
  params: {},
  members: { list },
});
const workerMethods = {
  list: method(obj({}), resourcesSchema),
  files: method(obj({ query: str() }), fileSearch),
};
export const WorkerResources = local("alex.worker-resources", {
  // 2: file search results carry `marks` and `complete`.
  version: 2,
  params: {},
  members: workerMethods,
});
export const ConversationResources = remote("alex.conversation-resources", {
  // 2: a new base (ticks replaced variants; older versions are refused, their pages reload).
  // 3: file search results carry `marks` and `complete`.
  version: 3,
  params: { conversation: str<ConversationId>() },
  hostAddress: conversationHost,
  methods: workerMethods,
});
export const Resources = remote("alex.resources", {
  // 2: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 2,
  params: {},
  hostAddress: serverHost,
  methods: { list },
});
