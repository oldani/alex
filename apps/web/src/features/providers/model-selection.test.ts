import { describe, expect, it } from "vitest";
import {
  clampThinking,
  modelKey,
  nextItem,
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
describe("resolveChoice", () => {
  it("leaves both choices blank without defaults", () => {
    expect(
      resolveChoice({ models: [model], requested: null, thinking: null }),
    ).toEqual({
      model: undefined,
      missing: undefined,
      thinking: null,
      levels: [],
    });
  });
  it("uses an available default", () => {
    expect(
      resolveChoice({
        models: [model],
        requested: selection(model),
        thinking: "low",
      }),
    ).toEqual({
      model,
      missing: undefined,
      thinking: "low",
      levels: model.thinkingLevels,
    });
  });
  it("names an unavailable default without choosing another model", () => {
    const requested = { provider: "test", modelId: "missing" };
    expect(
      resolveChoice({ models: [model], requested, thinking: "high" }),
    ).toEqual({
      model: undefined,
      missing: requested,
      thinking: null,
      levels: [],
    });
  });
  it("uses off for a model without reasoning", () => {
    const plain = {
      ...model,
      reasoning: false,
      thinkingLevels: ["off"],
    } satisfies ModelInfo;
    expect(
      resolveChoice({
        models: [plain],
        requested: selection(plain),
        thinking: null,
      }).thinking,
    ).toBe("off");
  });
  it("clamps a chosen level to the model's levels", () => {
    expect(
      resolveChoice({
        models: [model],
        requested: selection(model),
        thinking: "medium",
      }).thinking,
    ).toBe("high");
  });
  it("does not choose a level for a reasoning model", () => {
    expect(
      resolveChoice({
        models: [model],
        requested: selection(model),
        thinking: undefined,
      }).thinking,
    ).toBeNull();
  });
});
describe("model selection", () => {
  it("clamps like pi-ai and cycles real lists, including empty lists", () => {
    expect(clampThinking(["off", "low", "high"], "medium")).toBe("high");
    expect(clampThinking(["off", "low"], "max")).toBe("low");
    expect(clampThinking(["off"], "medium")).toBe("off");
    expect(clampThinking([], "medium")).toBe("off");
    expect(nextItem(["one", "two"], "two")).toBe("one");
    expect(nextItem([], "missing")).toBeUndefined();
    expect(modelKey({ provider: "a/b", modelId: "c" })).not.toBe(
      modelKey({ provider: "a", modelId: "b/c" }),
    );
  });
  it("cycles only enabled models, leaving a disabled current choice behind", () => {
    const [a, b, c, d] = ["a", "b", "c", "d"].map((id) => ({
      ...model,
      id,
      enabled: id !== "b" && id !== "d",
    })) as [ModelInfo, ModelInfo, ModelInfo, ModelInfo];
    const models = [a, b, c, d];
    expect(nextItem(pickable(models, a), a)).toBe(c);
    expect(nextItem(pickable(models, c), c)).toBe(a);
    expect(pickable(models, b)).toEqual([a, b, c]);
    expect(nextItem(pickable(models, b), b)).toBe(c);
  });
});
