import { expect, it } from "vitest";
import {
  modelKey,
  pickable,
  resolveChoice,
  selection,
} from "./model-selection";
import type { ModelInfo } from "@plugins/providers/contract";
const model: ModelInfo = {
  provider: "test",
  providerName: "Test",
  id: "reasoner",
  name: "Reasoner",
  contextWindow: 1000,
  maxTokens: 100,
  reasoning: true,
  thinkingLevels: ["off", "low", "high"],
  input: ["text"],
  cost: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 },
  enabled: true,
};

it("resolves stored model and thinking choices without choosing for the owner", () => {
  const plain: ModelInfo = {
    ...model,
    reasoning: false,
    thinkingLevels: ["off"],
  };
  const missing = { provider: "test", modelId: "missing" };
  const blank = {
    model: undefined,
    missing: undefined,
    thinking: null,
    levels: [],
  };
  const picked = (
    model: ModelInfo,
    thinking: ReturnType<typeof resolveChoice>["thinking"],
  ) => ({ model, missing: undefined, thinking, levels: model.thinkingLevels });
  const cases: [
    string,
    Parameters<typeof resolveChoice>[0],
    ReturnType<typeof resolveChoice>,
  ][] = [
    [
      "no defaults",
      { models: [model], requested: null, thinking: null },
      blank,
    ],
    [
      "available default",
      { models: [model], requested: selection(model), thinking: "low" },
      picked(model, "low"),
    ],
    [
      "missing default",
      { models: [model], requested: missing, thinking: "high" },
      { ...blank, missing },
    ],
    [
      "no reasoning",
      { models: [plain], requested: selection(plain), thinking: null },
      picked(plain, "off"),
    ],
    [
      "unsupported level",
      { models: [model], requested: selection(model), thinking: "medium" },
      picked(model, "high"),
    ],
    [
      "no thinking choice",
      { models: [model], requested: selection(model), thinking: undefined },
      picked(model, null),
    ],
  ];
  for (const [name, input, expected] of cases)
    expect(resolveChoice(input), name).toEqual(expected);
});

it("offers enabled models and a disabled current choice, with distinct identities", () => {
  const a = { ...model, id: "a" };
  const b = { ...model, id: "b", enabled: false };
  const c = { ...model, id: "c" };
  const d = { ...model, id: "d", enabled: false };
  const models = [a, b, c, d];
  expect(pickable(models, a)).toEqual([a, c]);
  expect(pickable(models, c)).toEqual([a, c]);
  expect(pickable(models, b)).toEqual([a, b, c]);
  expect(modelKey({ provider: "a/b", modelId: "c" })).not.toBe(
    modelKey({ provider: "a", modelId: "b/c" }),
  );
});
