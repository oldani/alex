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
  type Static,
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
  | { projectId?: string };
export type ResourceSummary = Static<typeof resourcesSchema>;
const list = method(obj({ projectId: opt(str()) }), resourcesSchema);
export const ResourceData = local("alex.resource-data", {
  version: 1,
  params: {},
  members: { list },
});
const workerMethods = {
  list: method(obj({}), resourcesSchema),
  files: method(
    obj({ query: str() }),
    obj({
      items: arr(obj({ kind: oneOf(["file", "directory"]), path: str() })),
      truncated: bool(),
    }),
  ),
};
export const WorkerResources = local("alex.worker-resources", {
  version: 1,
  params: {},
  members: workerMethods,
});
export const ConversationResources = remote("alex.conversation-resources", {
  version: 1,
  params: { conversation: str() },
  hostAddress: conversationHost,
  variants: { owner: { methods: workerMethods } },
});
export const Resources = remote("alex.resources", {
  version: 1,
  params: {},
  hostAddress: serverHost,
  variants: {
    owner: {
      methods: { list },
    },
  },
});
