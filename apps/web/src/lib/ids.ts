import type { ConversationId } from "@alex/app/v1";
/** A UUIDv7 (RFC 9562): a millisecond timestamp, then random bits, so IDs the page chooses sort by creation time. */
export function uuidv7(now = Date.now()): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let time = now;
  for (let index = 5; index >= 0; index--) {
    bytes[index] = time % 256;
    time = Math.floor(time / 256);
  }
  bytes[6] = 0x70 | ((bytes[6] ?? 0) & 0x0f);
  bytes[8] = 0x80 | ((bytes[8] ?? 0) & 0x3f);
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
  return [
    hex.slice(0, 4),
    hex.slice(4, 6),
    hex.slice(6, 8),
    hex.slice(8, 10),
    hex.slice(10),
  ]
    .map((part) => part.join(""))
    .join("-");
}

/** A new conversation's ID: the page chooses it, so a retried create finds the same conversation. */
export const newConversationId = () => uuidv7() as ConversationId;

/** The last 8 hex characters of a UUID: its random end. */
export const shortId = (id: string) => id.replaceAll("-", "").slice(-8);
