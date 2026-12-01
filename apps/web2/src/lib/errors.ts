import { isChordError, PluginError } from "@earendil-works/chord";

/** What the owner reads for a failed call: the server's own message, or a plain fallback. */
export function errorText(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return "Something went wrong. Try again.";
}

/**
 * Whether the server refused a call for good, so sending it again can't help: input it rejects, a call it forbids, or
 * a plugin error with one of `codes`. Anything else may be a lost answer.
 */
export const refusedBy = (
  error: unknown,
  codes: ReadonlySet<string> = new Set(),
) =>
  isChordError(error, "invalid") ||
  isChordError(error, "forbidden") ||
  (error instanceof PluginError && codes.has(error.code));
