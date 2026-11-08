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
import { metaValidator } from "./schemas";
const path = (id: string) => `/api/conversations/${encodeURIComponent(id)}`;
/** Retry transport failures once, reusing the body/request ID of the user action. */
async function command<T>(
  method: string,
  url: string,
  body?: unknown,
): Promise<T> {
  try {
    return await api<T>(method, url, body);
  } catch (error) {
    if (error instanceof Error && error.cause) return api<T>(method, url, body);
    throw error;
  }
}
export async function createConversation(
  body: Omit<CreateConversationBody, "requestId">,
) {
  const result = await command<unknown>("POST", "/api/conversations", {
    ...body,
    requestId: crypto.randomUUID(),
  });
  if (!created.check(result)) throw new Error("Invalid conversation reply");
  return result;
}
export async function submit(id: string, body: Omit<SubmitBody, "requestId">) {
  const result = await command<unknown>("POST", `${path(id)}/messages`, {
    ...body,
    requestId: crypto.randomUUID(),
  });
  if (!admitted.check(result)) throw new Error("Invalid submission reply");
  return result;
}
export const abort = (id: string) => command<void>("POST", `${path(id)}/abort`);
export async function continueRun(id: string) {
  const result = await command<unknown>("POST", `${path(id)}/continue`, {
    requestId: crypto.randomUUID(),
  });
  if (!admitted.check(result)) throw new Error("Invalid submission reply");
  return result;
}
export const withdraw = (id: string, submissionId: string) =>
  command<void>(
    "DELETE",
    `${path(id)}/inbox/${encodeURIComponent(submissionId)}`,
  );
export const deleteConversation = (id: string) =>
  command<void>("DELETE", path(id));
export async function updateConversation(
  id: string,
  change: UpdateConversationBody,
) {
  const result = await command<unknown>("PATCH", path(id), change);
  if (!metaValidator.check(result))
    throw new Error("Invalid conversation metadata");
  return result;
}
