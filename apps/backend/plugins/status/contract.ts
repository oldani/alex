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
  type ConversationId,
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
  // 2: adds `starting`.
  version: 2,
  params: {},
  members: {
    statuses: map(statusSchema),
    report: method(
      obj({ conversation: str<ConversationId>(), generation: int(), ...work }),
    ),
    /**
     * Marks a conversation working while its create runs, from before its row appears until its first send answers (by
     * then its worker reported itself). Counted: overlapping marks of one ID each take theirs back.
     */
    starting: method(
      obj({ conversation: str<ConversationId>(), starting: bool() }),
    ),
  },
});
/** What the `owner` tick gives `ConversationStatus`. */
export const STATUS_OWNER = ["statuses"] as const;
export const ConversationStatus = remote("alex.conversation-status", {
  // 2: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 2,
  params: {},
  hostAddress: serverHost,
  state: { statuses: map(statusSchema) },
  methods: { report: method(obj(work)) },
  ticks: {
    owner: { gives: STATUS_OWNER },
    worker: { gives: ["report"] },
  },
});
