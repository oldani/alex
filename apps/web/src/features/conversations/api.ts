import type {
  CreateConversationBody,
  SubmitBody,
  UpdateConversationBody,
} from "@alex/protocol";
import { compile, obj, str } from "@earendil-works/pi-schema";
import { api } from "@/lib/api";

const idSchema = str({ pattern: "^[1-9]\\d*$" });
const created = compile(obj({ conversationId: idSchema }));
const admitted = compile(obj({ submissionId: idSchema }));
type Validator<T> = { check: (value: unknown) => value is T };
const path = (id: string) => `/api/conversations/${encodeURIComponent(id)}`;

/**
 * Sends one user action, retrying once when the request never reached Alex (`api` sets `cause` only
 * then). Every command is idempotent: the body, and so its request ID, is the same on the retry.
 */
async function command<T = void>(
  method: string,
  url: string,
  body?: unknown,
  reply?: Validator<T>,
): Promise<T> {
  const send = () => api<unknown>(method, url, body);
  const result = await send().catch((error: unknown) => {
    if (error instanceof Error && error.cause) return send();
    throw error;
  });
  if (reply && !reply.check(result)) throw new Error("Unexpected reply");
  return result as T;
}
const withRequestId = <T>(body: T) => ({
  ...body,
  requestId: crypto.randomUUID(),
});

export const createConversation = (
  body: Omit<CreateConversationBody, "requestId">,
) => command("POST", "/api/conversations", withRequestId(body), created);
export const submit = (id: string, body: Omit<SubmitBody, "requestId">) =>
  command("POST", `${path(id)}/messages`, withRequestId(body), admitted);
export const continueRun = (id: string) =>
  command("POST", `${path(id)}/continue`, withRequestId({}), admitted);
export const abort = (id: string) => command("POST", `${path(id)}/abort`);
export const withdraw = (id: string, submissionId: string) =>
  command("DELETE", `${path(id)}/inbox/${encodeURIComponent(submissionId)}`);
export const deleteConversation = (id: string) => command("DELETE", path(id));
/** The change arrives over the conversation's socket view. */
export const updateConversation = (
  id: string,
  change: UpdateConversationBody,
) => command("PATCH", path(id), change);
