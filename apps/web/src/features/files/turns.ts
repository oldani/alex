import type { Step } from "@plugins/files/contract";
import type { RenderItem } from "@/features/conversations/selectors";
/** Attach summaries to existing transcript items, keeping steered inputs inside their original run. */
export function changesAfter(
  items: readonly RenderItem[],
  steps: readonly Step[],
  busy: boolean,
) {
  const stepRows = new Map<string, Step>();
  for (const step of steps) {
    const tools = items.filter(
      (i) => i.kind === "toolCall" && String(i.entryId) === step.entry,
    );
    const last = tools.at(-1);
    if (last && tools.every((i) => i.kind === "toolCall" && !!i.result))
      stepRows.set(last.key, step);
  }
  const turns = [...new Set(steps.map((s) => s.turn))].sort(
    (a, b) => Number(a) - Number(b),
  );
  const turnRows = new Map<string, string>();
  for (const [index, turn] of turns.entries()) {
    const next = turns[index + 1];
    const lastStep = Math.max(
      ...steps.filter((s) => s.turn === turn).map((s) => Number(s.entry)),
    );
    const terminal = items.find(
      (i) =>
        i.endsTurn &&
        i.entryId !== undefined &&
        i.entryId >= lastStep &&
        (!next || i.entryId < Number(next)),
    );
    if (!next && busy && !terminal) continue;
    const last =
      terminal ??
      items
        .filter(
          (i) =>
            i.entryId !== undefined &&
            i.entryId >= Number(turn) &&
            (!next || i.entryId < Number(next)),
        )
        .at(-1);
    if (last) turnRows.set(last.key, turn);
  }
  return { stepRows, turnRows };
}
