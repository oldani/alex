import { expect, it } from "vitest";
import type { RenderItem } from "@/features/conversations/selectors";
import type { Step } from "@plugins/files/contract";
import { changesAfter } from "./turns";
const user = (id: number): RenderItem => ({
  kind: "user",
  key: String(id),
  entryId: id,
  content: "input",
});
const steps: Step[] = [
  { entry: "2", turn: "1", untracked: false, files: [], more: 0 },
  { entry: "6", turn: "5", untracked: false, files: [], more: 0 },
];
it("does not move a completed summary into a later turn without changed files", () => {
  const items: RenderItem[] = [
    user(1),
    {
      kind: "assistantText",
      key: "end",
      entryId: 4,
      text: "Done",
      endsTurn: true,
    },
    user(5),
    {
      kind: "assistantText",
      key: "next",
      entryId: 7,
      text: "No changes",
      endsTurn: true,
    },
  ];
  expect([...changesAfter(items, steps.slice(0, 1), false).turnRows]).toEqual([
    ["end", "1"],
  ]);
  expect([...changesAfter(items, steps.slice(0, 1), true).turnRows]).toEqual([
    ["end", "1"],
  ]);
});
it("keeps a steered user input in the original run and delays the active turn summary", () => {
  const items = [user(1), user(3), user(5), user(7)];
  expect([...changesAfter(items, steps, true).turnRows]).toEqual([["3", "1"]]);
  expect([...changesAfter(items, steps, false).turnRows]).toEqual([
    ["3", "1"],
    ["7", "5"],
  ]);
});
