import { describe, expect, it } from "vitest";
import { clampThinking, modelKey, nextItem } from "./model-selection";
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
});
