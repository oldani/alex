import { RUBRIC } from "@plugins/reviews/prompt";

/** A user message that carries a review report: the text around it, and the report. */
export function splitReport(text: string) {
  const match = text.match(
    /<review-report conversation="([^"]*)">\n?([\s\S]*?)\n?<\/review-report>/,
  );
  if (!match || match.index === undefined) return undefined;
  return {
    before: text.slice(0, match.index).trim(),
    conversation: match[1] ?? "",
    report: match[2] ?? "",
    after: text.slice(match.index + match[0].length).trim(),
  };
}

const INSTRUCTIONS = "\n\nInstructions for this review:\n\n";
/** A review's first message: its heading and the owner's instructions; the rest is the prompt, shown on request. */
export function splitReviewPrompt(text: string) {
  if (!text.startsWith("Review ") || !text.includes(RUBRIC)) return undefined;
  const at = text.lastIndexOf(INSTRUCTIONS);
  return {
    heading: text.slice(0, text.indexOf("\n")).trim(),
    instructions: at === -1 ? "" : text.slice(at + INSTRUCTIONS.length).trim(),
  };
}
