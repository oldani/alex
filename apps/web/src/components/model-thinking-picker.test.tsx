// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { ModelInfo } from "@plugins/providers/contract";
import type { ThinkingLevel } from "@plugins/settings/contract";
import { ModelThinkingPicker } from "./model-thinking-picker";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const model = (
  id: string,
  thinkingLevels: ThinkingLevel[],
  provider = "zen",
  name = id,
): ModelInfo => ({
  provider,
  providerName: provider === "zen" ? "OpenCode Zen" : "OpenRouter",
  id,
  name,
  reasoning: thinkingLevels.length > 1,
  thinkingLevels,
  contextWindow: 1000,
  input: ["text"],
  enabled: true,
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
async function open(props: {
  models: ModelInfo[];
  value?: ModelInfo | undefined;
  onChange: (...args: unknown[]) => void;
}) {
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      <ModelThinkingPicker
        models={props.models}
        value={props.value}
        thinking={props.value ? "high" : null}
        thinkingFor={(m) => remembered[m.id] ?? "off"}
        onChange={props.onChange}
      />,
    ),
  );
  const trigger = container.querySelector("button");
  await act(async () => trigger?.click());
  const input = document.querySelector<HTMLInputElement>(
    'input[placeholder="Search models"]',
  );
  if (!trigger || !input) throw new Error("Picker did not open");
  return { trigger, input };
}
const press = (input: HTMLInputElement, key: string) =>
  act(async () => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
const rows = () =>
  [...document.querySelectorAll("[cmdk-item]")].map((el) => el.textContent);

it("walks models with ↑↓, sets only the highlighted model's thinking with ←→, and uses both with ↵", async () => {
  const onChange = vi.fn();
  const { trigger, input } = await open({
    models,
    value: models[0],
    onChange,
  });
  expect(trigger.textContent).toBe("Opushigh");
  expect(rows()).toEqual(["Opushigh", "Sonnetlow", "MiniNo thinking"]);
  await press(input, "ArrowDown");
  await press(input, "ArrowRight");
  expect(rows()).toEqual(["Opushigh", "Sonnetmedium", "MiniNo thinking"]);
  await press(input, "Enter");
  expect(onChange).toHaveBeenCalledExactlyOnceWith(
    { provider: "zen", modelId: "Sonnet" },
    "medium",
  );
  expect(document.querySelector("[cmdk-item]")).toBeNull();
});

it("discards thinking edits on Escape and starts fresh when reopened", async () => {
  const onChange = vi.fn();
  const { trigger, input } = await open({ models, value: models[0], onChange });
  await press(input, "ArrowLeft");
  expect(rows()[0]).toBe("Opuslow");
  await press(input, "Escape");
  expect(onChange).not.toHaveBeenCalled();
  expect(document.querySelector("[cmdk-item]")).toBeNull();
  await act(async () => trigger.click());
  expect(rows()[0]).toBe("Opushigh");
});

it("searches provider names and model IDs, then returns the exact model selection", async () => {
  const onChange = vi.fn();
  const { input } = await open({
    models: [
      model("shared", ["off"], "zen", "Alpha"),
      model("beta-code", ["off", "high"], "zen", "Beta"),
      model("shared", ["off"], "router", "Alpha"),
    ],
    onChange,
  });
  const setValue = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  async function search(value: string) {
    await act(async () => {
      setValue?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  const headings = () =>
    [...document.querySelectorAll("[cmdk-group-heading]")].map(
      (el) => el.textContent,
    );
  await search("alpha");
  expect(headings()).toEqual(["OpenCode Zen", "OpenRouter"]);
  await search("openrouter");
  expect(rows()).toEqual(["AlphaNo thinking"]);
  await search("beta-code");
  expect(rows()).toEqual(["Betaoff"]);
  await press(input, "Enter");
  expect(onChange).toHaveBeenCalledExactlyOnceWith(
    { provider: "zen", modelId: "beta-code" },
    "off",
  );
});

it("lists only enabled models, plus a disabled current choice", async () => {
  const disabled = (m: ModelInfo) => ({ ...m, enabled: false });
  const opus = disabled(model("Opus", ["off", "low", "high"]));
  await open({
    models: [opus, models[1] as ModelInfo, disabled(model("Mini", ["off"]))],
    value: opus,
    onChange: vi.fn(),
  });
  expect(rows()).toEqual(["Opushigh", "Sonnetlow"]);
});

it("points to provider settings when no model is enabled", async () => {
  await open({
    models: models.map((m) => ({ ...m, enabled: false })),
    onChange: vi.fn(),
  });
  expect(rows()).toEqual([]);
  expect(document.querySelector("[cmdk-empty]")?.textContent).toBe(
    "No models enabled. Choose models in Settings → Providers.",
  );
});
