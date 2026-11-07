import { describe, expect, it } from "vitest";
import { clampThinking, modelKey, nextItem } from "./model-selection";
import {
  loginValidator,
  providersValidator,
  settingsValidator,
} from "./schemas";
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
  it("validates provider, login, and settings payloads at the network boundary", () => {
    expect(
      providersValidator.check([
        { id: "fake", name: "Fake", configured: false, methods: [] },
      ]),
    ).toBe(true);
    expect(
      loginValidator.check({
        status: "running",
        events: [],
        prompt: { id: "p", type: "manual_code", message: "Paste code" },
      }),
    ).toBe(true);
    expect(loginValidator.check({ status: "done", access: "secret" })).toBe(
      false,
    );
    expect(
      settingsValidator.check({
        defaultModel: null,
        defaultThinking: "medium",
      }),
    ).toBe(true);
    expect(
      settingsValidator.check({
        defaultModel: null,
        defaultThinking: "Medium",
      }),
    ).toBe(false);
  });
});
