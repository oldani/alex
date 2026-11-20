// @vitest-environment happy-dom
import { act, useRef } from "react";
import {
  createShortcuts,
  isMac,
  useShortcutHandler,
} from "@/features/shortcuts/shortcuts";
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
type Props = {
  models: ModelInfo[];
  value?: ModelInfo | undefined;
  onChange: (...args: unknown[]) => void;
};

function ComposerPicker(props: Props) {
  const trigger = useRef<HTMLButtonElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const noop = () => {};
  useShortcutHandler(
    createShortcuts(
      {
        new: noop,
        palette: noop,
        sidebar: noop,
        composer: noop,
        search: noop,
        previous: noop,
        next: noop,
        project: noop,
        model: () => trigger.current?.click(),
        showThinking: noop,
        tools: noop,
        stop: noop,
        settle: noop,
        tree: noop,
        add: noop,
        theme: noop,
        waiting: noop,
      },
      { running: false, hasConversation: true, waitingCount: 0 },
    ),
  );
  return (
    <>
      <textarea ref={composer} />
      <ModelThinkingPicker
        models={props.models}
        value={props.value}
        thinking={props.value ? "high" : null}
        thinkingFor={(m) => remembered[m.id] ?? "off"}
        onChange={props.onChange}
        triggerRef={trigger}
        returnFocus={composer}
      />
    </>
  );
}

async function open(props: Props, fromComposer = false) {
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(<ComposerPicker {...props} />));
  const trigger = container.querySelector("button");
  if (fromComposer) {
    const composer = container.querySelector("textarea");
    if (!composer) throw new Error("Missing composer");
    await act(async () => composer.focus());
    for (const [key, code, handled] of [
      [" ", "Space", false],
      ["T", "KeyT", false],
      ["M", "KeyM", true],
    ] as const) {
      const event = new KeyboardEvent("keydown", {
        key,
        code,
        metaKey: isMac,
        ctrlKey: !isMac,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      });
      await act(async () => composer.dispatchEvent(event));
      expect(event.defaultPrevented).toBe(handled);
    }
  } else {
    await act(async () => trigger?.click());
  }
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

it("opens from the composer shortcut and Enter picks the highlighted model and thinking", async () => {
  const onChange = vi.fn();
  const { trigger, input } = await open(
    {
      models,
      value: models[0],
      onChange,
    },
    true,
  );
  expect(document.activeElement).toBe(input);
  expect(trigger.textContent).toBe("Opushigh");
  expect(rows()).toEqual(["Opushigh", "Sonnetlow", "MiniNo thinking"]);
  await press(input, "ArrowDown");
  await press(input, "ArrowRight");
  expect(onChange).not.toHaveBeenCalled();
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
