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

export type ResourceSummary = Static<typeof resourcesSchema>;
export const ResourceData = local("alex.resource-data", {
  version: 1,
  params: {},
  members: { list: method(obj({ projectId: opt(str()) }), resourcesSchema) },
});
export const Resources = remote("alex.resources", {
  version: 1,
  params: {},
  hostAddress: serverHost,
  variants: {
    owner: {
      methods: {
        list: method(obj({ projectId: opt(str()) }), resourcesSchema),
      },
    },
  },
});
