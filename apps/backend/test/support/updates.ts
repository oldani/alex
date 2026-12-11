import { writeFile } from "node:fs/promises";
import type { EntryRecord } from "@earendil-works/pi-durable";
import { until, type ConversationId } from "#src/app/v1/index.ts";
import { ctx } from "./chord.ts";
import type { workerFixture } from "./workers.ts";

/**
 * Writes `content(attempt)` to `path` until `marked()` holds: a file watcher that started just before can miss the
 * first change.
 */
export async function writeUntilMarked(
  path: string,
  content: (attempt: number) => string,
  marked: () => boolean,
) {
  for (let attempt = 0; attempt < 20; attempt++) {
    await writeFile(path, content(attempt));
    for (let waited = 0; waited < 1000; waited += 25) {
      if (marked()) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
  throw new Error(`No watcher marked ${path}`);
}

export const applyCall =
  'fauxAssistantMessage(fauxToolCall("apply_changes",{}),{stopReason:"toolUse"})';
export const answer = (text: string) =>
  `fauxAssistantMessage(${JSON.stringify(text)})`;
type Fixture = Awaited<ReturnType<typeof workerFixture>>;

/** The original branch's entries once it answered `done`. */
export async function entries(f: Fixture, id: ConversationId, done: string) {
  const transcript = await f.transcript(id);
  await until(
    transcript.view,
    (v) =>
      v.entries.some((e) =>
        e.model?.some(
          (m) =>
            m.role === "assistant" &&
            m.content.some((p) => p.type === "text" && p.text === done),
        ),
      ),
    ctx,
  );
  return (await transcript.entries({ order: "ascending", limit: 200 }, ctx))
    .items;
}
export const toolTexts = (items: readonly EntryRecord[]) =>
  items.flatMap((e) =>
    (e.model ?? []).flatMap((m) =>
      m.role === "toolResult"
        ? [m.content.map((p) => ("text" in p ? String(p.text) : "")).join("")]
        : [],
    ),
  );
