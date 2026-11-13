// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { ModelInfo } from "@plugins/providers/contract";
import { ModelPicker } from "./model-picker";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.mock("@/features/providers/use-providers", () => ({
  useProviders: () => ({
    providers: [
      { id: "zen", name: "OpenCode Zen" },
      { id: "router", name: "OpenRouter" },
    ],
  }),
}));
const models: ModelInfo[] = [
  {
    provider: "router",
    id: "shared",
    name: "Alpha",
    reasoning: false,
    thinkingLevels: ["off"],
    contextWindow: 1000,
    input: ["text"],
  },
  {
    provider: "zen",
    id: "shared",
    name: "Alpha",
    reasoning: false,
    thinkingLevels: ["off"],
    contextWindow: 1000,
    input: ["text"],
  },
  {
    provider: "zen",
    id: "beta-code",
    name: "Beta",
    reasoning: true,
    thinkingLevels: ["off", "high"],
    contextWindow: 1000,
    input: ["text"],
  },
];
const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;
afterEach(async () => {
  await act(async () => root?.unmount());
  container.remove();
});

it("searches provider names and model IDs, then returns the exact model selection", async () => {
  document.body.append(container);
  root = createRoot(container);
  const onChange = vi.fn();
  await act(async () =>
    root.render(
      <ModelPicker models={models} value={null} onChange={onChange} />,
    ),
  );
  const trigger = container.querySelector<HTMLButtonElement>("[role=combobox]");
  expect(trigger?.textContent).toBe("Model");
  await act(async () => trigger?.click());
  expect(
    [...document.querySelectorAll("[cmdk-group-heading]")].map(
      (el) => el.textContent,
    ),
  ).toEqual(["OpenCode Zen", "OpenRouter"]);
  const input = document.querySelector<HTMLInputElement>(
    'input[placeholder="Search models"]',
  );
  if (!input) throw new Error("Search input did not open");
  const setValue = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  async function search(value: string) {
    await act(async () => {
      setValue?.call(input, value);
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  await search("Alpha");
  expect(document.querySelectorAll("[cmdk-item]")).toHaveLength(2);
  expect(
    [
      ...document.querySelectorAll(
        "[cmdk-group]:not([hidden]) [cmdk-group-heading]",
      ),
    ].map((el) => el.textContent),
  ).toEqual(["OpenCode Zen", "OpenRouter"]);
  await search("OpenRouter");
  expect(
    [...document.querySelectorAll("[cmdk-item]")].map((el) => el.textContent),
  ).toEqual(["Alpha"]);
  await search("beta-code");
  const item = document.querySelector<HTMLElement>("[cmdk-item]");
  expect(item?.textContent).toBe("Beta");
  expect(document.querySelectorAll("[cmdk-item]")).toHaveLength(1);
  await act(async () => item?.click());
  expect(onChange).toHaveBeenCalledExactlyOnceWith({
    provider: "zen",
    modelId: "beta-code",
  });
  expect(trigger?.getAttribute("aria-expanded")).toBe("false");
});
