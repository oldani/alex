// Adapted from pi/apps/p2/src/hosts/host-packages.ts (MIT).
import * as faux from "@earendil-works/pi-ai/providers/faux";
import * as piAi from "@earendil-works/pi-ai";
import * as allProviders from "@earendil-works/pi-ai/providers/all";
import * as models from "@earendil-works/pi-ai/models";
import * as durable from "@earendil-works/pi-durable";
import * as durableImages from "@earendil-works/pi-durable/images/node";
import * as durableTools from "@earendil-works/pi-durable/tools";
import * as durableCodemode from "@earendil-works/pi-durable/codemode";
import * as durableEnv from "@earendil-works/pi-durable/env";
import * as durableEnvNode from "@earendil-works/pi-durable/env/node";
import * as codemode from "@earendil-works/pi-codemode";
import * as env from "@earendil-works/pi-env";
import * as mcp from "@earendil-works/pi-mcp";
import * as mcpOAuth from "@earendil-works/pi-mcp/oauth";
import * as schema from "@earendil-works/pi-schema";
import * as yaml from "yaml";
import * as ignore from "ignore";
import * as api from "@alex/app/v1";
import * as apiNode from "@alex/app/v1/node";
import * as apiServer from "@alex/app/v1/server";
import * as apiWorker from "@alex/app/v1/worker";
const shared = {
  "@earendil-works/pi-ai/providers/all": allProviders,
  // Tests run the providers plugin with faux as its only provider.
  "@earendil-works/pi-ai/providers/faux": faux,
  "@earendil-works/pi-ai": piAi,
  "@earendil-works/pi-ai/models": models,
  "@earendil-works/pi-durable": durable,
  "@earendil-works/pi-durable/tools": durableTools,
  "@earendil-works/pi-durable/images/node": durableImages,
  "@earendil-works/pi-durable/codemode": durableCodemode,
  "@earendil-works/pi-durable/env": durableEnv,
  "@earendil-works/pi-durable/env/node": durableEnvNode,
  "@earendil-works/pi-codemode": codemode,
  "@earendil-works/pi-env": env,
  "@earendil-works/pi-mcp": mcp,
  "@earendil-works/pi-mcp/oauth": mcpOAuth,
  "@earendil-works/pi-schema": schema,
  yaml: yaml,
  ignore: ignore,
  "@alex/app/v1": api,
  "@alex/app/v1/node": apiNode,
};
export const SERVER_PACKAGES = { ...shared, "@alex/app/v1/server": apiServer };
export const WORKER_PACKAGES = {
  ...shared,
  "@alex/app/v1/worker": apiWorker,
};
