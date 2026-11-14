// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { ModelInfo } from "@plugins/providers/contract";
import type { ThinkingLevel } from "@plugins/settings/contract";
import { ModelThinkingPicker } from "./model-thinking-picker";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const model = (id: string, thinkingLevels: ThinkingLevel[]): ModelInfo => ({
  provider: "zen",
  providerName: "OpenCode Zen",
  id,
  name: id,
  reasoning: thinkingLevels.length > 1,
  thinkingLevels,
  contextWindow: 1000,
  input: ["text"],
});
const models = [
  model("Opus", ["off", "low", "high"]),
  model("Sonnet", ["off", "low", "medium", "high"]),
  model("Mini", ["off"]),
];
const remembered: Record<string, ThinkingLevel> = {
  Opus: "high",
  Sonnet: "low",
};
const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;
afterEach(async () => {
  await act(async () => root?.unmount());
  container.remove();
});

it("walks models with ↑↓, sets only the highlighted model's thinking with ←→, and uses both with ↵", async () => {
  document.body.append(container);
  root = createRoot(container);
  const onChange = vi.fn();
  await act(async () =>
    root.render(
      <ModelThinkingPicker
        models={models}
        value={models[0]}
        thinking="high"
        thinkingFor={(m) => remembered[m.id] ?? "off"}
        onChange={onChange}
      />,
    ),
  );
  const trigger = container.querySelector("button");
  expect(trigger?.textContent).toBe("OpusHigh");
  await act(async () => trigger?.click());
  const input = document.querySelector<HTMLInputElement>(
    'input[placeholder="Search models"]',
  );
  if (!input) throw new Error("Search input did not open");
  const press = (key: string) =>
    act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    });
  const rows = () =>
    [...document.querySelectorAll("[cmdk-item]")].map((el) => el.textContent);
  expect(rows()).toEqual(["OpusHigh", "SonnetLow", "MiniNo thinking"]);
  await press("ArrowDown");
  await press("ArrowRight");
  expect(rows()).toEqual(["OpusHigh", "SonnetMedium", "MiniNo thinking"]);
  await press("Enter");
  expect(onChange).toHaveBeenCalledExactlyOnceWith(
    { provider: "zen", modelId: "Sonnet" },
    "medium",
  );
  expect(document.querySelector("[cmdk-item]")).toBeNull();
});
