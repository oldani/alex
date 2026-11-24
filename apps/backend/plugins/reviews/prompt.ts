// Pure texts of a review, shared with the web app. The rubric comes from the owner's pi review extension
// (oh-my-pi/extensions/review, itself forked from earendil-works/pi-review, MIT).
import type { ReviewTarget } from "./contract.ts";

export const RUBRIC = `Tell me about the overall code quality, code design, and architecture.

Please review with these questions in mind:
- Does it follow best practices?
- Does it introduce unnecessary complexity?
- Can we make it simpler?
- What would you have done differently?
- Can we reduce the amount of code and still achieve the same result?
- Is it doing dumb things?
- Can we improve the code? How?

Focus on practical, actionable feedback. Prioritize the most important issues first.`;

const short = (sha: string) => sha.slice(0, 7);
const cut = (text: string, length: number) =>
  text.length > length ? `${text.slice(0, length - 1)}…` : text;

/** What a target reviews, in a few words: `commit abc1234 ("Fix it")`. */
export function targetHint(target: ReviewTarget) {
  switch (target.kind) {
    case "uncommitted":
      return "uncommitted changes";
    case "commit":
      return target.subject
        ? `commit ${short(target.commit)} ("${cut(target.subject, 50)}")`
        : `commit ${short(target.commit)}`;
    case "range":
      return target.count === 1
        ? `1 commit ${short(target.to)}`
        : `${target.count} commits ${short(target.from)}..${short(target.to)}`;
    case "branch":
      return `changes against ${target.base}`;
  }
}

/** What to review and the git commands that show it, limited to the conversation's folder (`-- .`). */
function scope(target: ReviewTarget) {
  switch (target.kind) {
    case "uncommitted":
      return "Review the current code changes (staged, unstaged, and untracked files). Run `git status --short -- .` and `git diff HEAD -- .`, and read each untracked file.";
    case "commit":
      return `Review the code changes introduced by commit ${target.commit}${target.subject ? ` ("${target.subject}")` : ""}. Run \`git show --stat ${target.commit} -- .\`, then \`git show ${target.commit} -- .\`.`;
    case "range":
      return `Review the code changes introduced by the commit range ${target.from} through ${target.to} (inclusive, ${target.count} ${target.count === 1 ? "commit" : "commits"} in this folder). Run \`git log --oneline ${target.to} --not ${target.from}^@ -- .\` to list them, and \`git diff ${target.base} ${target.to} -- .\` to inspect the cumulative changes.`;
    case "branch":
      return `Review the code changes against the base branch '${target.base}'. The merge base commit for this comparison is ${target.mergeBase}. Run \`git log --oneline ${target.mergeBase}..HEAD -- .\` to list the commits, and \`git diff ${target.mergeBase} -- .\` to inspect the changes, uncommitted ones included. Also read the untracked files that \`git status --short -- .\` lists.`;
  }
}

/** The review conversation's first message. Its first line also becomes the conversation's title. */
export function reviewMessage(
  target: ReviewTarget,
  instructions: string,
  autoReport: boolean,
) {
  const parts = [
    `Review ${targetHint(target)}.`,
    RUBRIC,
    "---",
    `Please perform a code review with the following focus:\n\n${scope(target)}`,
    "The review covers this folder only: keep `-- .` on git commands. The folder is shared with the conversation that made these changes, and its agent may still be working. Number your findings by priority, each with `path:line`, why it matters, and a suggested change. Keep defects apart from optional improvements.",
    autoReport
      ? "When your review is done, send it back with `report_review`."
      : "When I ask you to report back, use `report_review`.",
  ];
  const typed = instructions.trim();
  if (typed) parts.push(`Instructions for this review:\n\n${typed}`);
  return parts.join("\n\n");
}

/** What the parent receives: the report, in a block the web app shows as a card. */
export function reportMessage(
  review: { id: string; target: ReviewTarget },
  title: string,
  report: string,
) {
  return [
    `Review report from "${title}" (${targetHint(review.target)}).`,
    `<review-report conversation="${review.id}">\n${report.trim()}\n</review-report>`,
    "Address the open findings in order of importance. The reviewer already made the changes listed under Fixed in this folder; don't redo them. If you think a finding is wrong, say why. Run the relevant checks when you're done.",
  ].join("\n\n");
}
