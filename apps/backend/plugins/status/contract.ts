import {
  local,
  remote,
  method,
  obj,
  str,
  int,
  bool,
  opt,
  map,
  serverHost,
  type Static,
} from "@alex/app/v1";
export const statusSchema = obj({
  running: bool(),
  working: bool(),
  step: opt(str()),
  error: opt(str()),
  pid: opt(int()),
});
export type ConversationWorkerStatus = Static<typeof statusSchema>;
/** What a worker reports about itself; its conversation and generation come from its principal. */
const work = { working: bool(), step: opt(str()) };
export const StatusReport = local("alex.worker-status", {
  version: 1,
  params: {},
  members: { push: method(obj({})) },
});
export const StatusStore = local("alex.status-store", {
  version: 1,
  params: {},
  members: {
    statuses: map(statusSchema),
    report: method(obj({ conversation: str(), generation: int(), ...work })),
  },
});
export const ConversationStatus = remote("alex.conversation-status", {
  version: 1,
  params: {},
  hostAddress: serverHost,
  variants: {
    owner: { state: { statuses: map(statusSchema) } },
    worker: { methods: { report: method(obj(work)) } },
  },
});
