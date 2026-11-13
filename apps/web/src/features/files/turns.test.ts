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
it("keeps a steered user input in the original run and delays the active turn summary", () => {
  const items = [user(1), user(3), user(5), user(7)];
  expect([...changesAfter(items, steps, true).turnRows]).toEqual([["3", "1"]]);
  expect([...changesAfter(items, steps, false).turnRows]).toEqual([
    ["3", "1"],
    ["7", "5"],
  ]);
});
