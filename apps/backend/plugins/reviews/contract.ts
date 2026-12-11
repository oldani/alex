import {
  arr,
  bool,
  int,
  lit,
  local,
  method,
  modelSchema,
  nullable,
  obj,
  opt,
  queries,
  remote,
  serverHost,
  str,
  thinkingSchema,
  union,
  type Static,
  requestIdSchema,
  type ConversationId,
  conversationIdSchema,
} from "@alex/app/v1";

const id = conversationIdSchema;
/** A full commit ID, SHA-1 or SHA-256. */
const sha = str({ pattern: "^[0-9a-f]{40}([0-9a-f]{24})?$" });
/** A ref as the owner typed it. Git validates it; it can't start with "-" or hold whitespace. */
const ref = str({ min: 1, max: 200, pattern: "^[^-\\s][^\\s]*$" });
/** What the owner asks to review. */
export const targetInput = union([
  obj({ kind: lit("uncommitted") }),
  obj({ kind: lit("commit"), ref }),
  /** Inclusive of `from`; `to` defaults to HEAD. */
  obj({ kind: lit("range"), from: ref, to: opt(ref) }),
  /** What the branch adds to `base` since their merge base, uncommitted changes included. */
  obj({ kind: lit("branch"), base: ref }),
]);
export type TargetInput = Static<typeof targetInput>;
/** A target resolved when the review starts: commits are pinned, so later commits don't move it. */
export const reviewTarget = union([
  obj({ kind: lit("uncommitted") }),
  obj({ kind: lit("commit"), commit: sha, subject: str() }),
  /** `base` is `from`'s parent, or the empty tree for a root commit. */
  obj({
    kind: lit("range"),
    from: sha,
    to: sha,
    base: sha,
    count: int({ min: 1 }),
  }),
  obj({ kind: lit("branch"), base: str(), mergeBase: sha }),
]);
export type ReviewTarget = Static<typeof reviewTarget>;
export const review = obj({
  /** The review conversation's ID. */
  id,
  /** The conversation whose changes it reviews, and that its reports go to. */
  parent: id,
  target: reviewTarget,
  reports: int({ min: 0 }),
  createdAt: int(),
});
export type Review = Static<typeof review>;
/** Resolves the target in the parent's folder and writes the first message; nothing is created yet. */
const prepareInput = obj({
  parent: id,
  target: targetInput,
  /** What the owner typed for this review only, appended to the prompt. */
  instructions: str({ max: 20_000 }),
  /** Asks the reviewer to call `report_review` by itself when its review is done. */
  autoReport: bool(),
});
export type PrepareInput = Static<typeof prepareInput>;
const prepared = obj({ target: reviewTarget, content: str() });
export type Prepared = Static<typeof prepared>;
const startInput = obj({
  id,
  requestId: requestIdSchema,
  parent: id,
  target: reviewTarget,
  /** The first message, as `prepare` wrote it. */
  content: str({ min: 1, max: 100_000 }),
  model: modelSchema,
  thinking: thinkingSchema,
});
export type StartInput = Static<typeof startInput>;
const prepare = method(prepareInput, prepared);
const start = method(
  startInput,
  obj({ conversationId: id, submissionId: str() }),
);
const report = str({ min: 1, max: 100_000 });
const reported = obj({ submissionId: str(), parentTitle: str() });
export const ReviewData = local("alex.review-data", {
  version: 1,
  params: {},
  members: {
    prepare,
    start,
    /** The review that conversation `conversation` is, if it is one. */
    mine: method(
      obj({ conversation: str<ConversationId>() }),
      nullable(review),
    ),
    /** Sends a review's report to its parent, once per `callId`. */
    report: method(
      obj({
        conversation: str<ConversationId>(),
        callId: str({ min: 1 }),
        report,
      }),
      reported,
    ),
    rows: queries(review, { one: obj({ id }), of: obj({ parent: id }) }),
  },
});
/** What each tick gives `Reviews`. */
export const REVIEWS_OWNER = ["prepare", "start"] as const;
export const REVIEWS_WORKER = ["mine", "report"] as const;
export const Reviews = remote("alex.reviews", {
  // 2: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 2,
  params: {},
  hostAddress: serverHost,
  methods: {
    prepare,
    start,
    /** A worker asks about its own conversation, which comes from its principal. */
    mine: method(obj({}), nullable(review)),
    report: method(obj({ callId: str({ min: 1 }), report }), reported),
  },
  ticks: {
    owner: { gives: REVIEWS_OWNER },
    worker: { gives: REVIEWS_WORKER },
  },
});
/** Whether a conversation is a review, and of what. */
export const ConversationReview = remote("alex.conversation-review", {
  // 2: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 2,
  params: { id },
  hostAddress: serverHost,
  state: { review: nullable(review) },
});
/** A conversation's reviews, newest first. */
export const ConversationReviews = remote("alex.conversation-reviews", {
  // 2: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 2,
  params: { parent: id },
  hostAddress: serverHost,
  state: { reviews: arr(review) },
});
