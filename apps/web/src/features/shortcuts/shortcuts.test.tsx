// @vitest-environment happy-dom
import { act, useRef } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ModelThinkingPicker } from "@/components/model-thinking-picker";
import { createShortcuts, isMac, useShortcutHandler } from "./shortcuts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const model = {
  provider: "test",
  providerName: "Test",
  id: "model",
  name: "Model",
  reasoning: true,
  thinkingLevels: ["off", "low", "high"],
  contextWindow: 1000,
  input: ["text"],
  enabled: true,
} satisfies import("@plugins/providers/contract").ModelInfo;

function View({ onChange }: { onChange: () => void }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const noop = () => {};
  const shortcuts = createShortcuts(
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
  );
  useShortcutHandler(shortcuts);
  return (
    <>
      <textarea ref={composer} />
      <ModelThinkingPicker
        models={[model]}
        value={model}
        thinking="low"
        thinkingFor={() => "high"}
        onChange={onChange}
        triggerRef={trigger}
        returnFocus={composer}
      />
    </>
  );
}

it("opens the picker from the composer and applies thinking only on Enter", async () => {
  const onChange = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<View onChange={onChange} />));
    const composer = host.querySelector("textarea");
    if (!composer) throw new Error("Missing composer");
    const shortcut = async (key: string, code: string) => {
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
      return event;
    };
    expect((await shortcut(" ", "Space")).defaultPrevented).toBe(false);
    expect((await shortcut("T", "KeyT")).defaultPrevented).toBe(false);
    expect((await shortcut("M", "KeyM")).defaultPrevented).toBe(true);
    const search = document.querySelector<HTMLInputElement>(
      'input[placeholder="Search models"]',
    );
    if (!search) throw new Error("Picker did not open");
    expect(document.activeElement).toBe(search);
    expect(document.querySelector("[cmdk-item]")?.textContent).toBe("Modellow");
    expect(onChange).not.toHaveBeenCalled();
    await act(async () =>
      search.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowRight",
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    expect(document.querySelector("[cmdk-item]")?.textContent).toBe(
      "Modelhigh",
    );
    expect(onChange).not.toHaveBeenCalled();
    await act(async () =>
      search.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      ),
    );
    expect(onChange).toHaveBeenCalledExactlyOnceWith(
      { provider: "test", modelId: "model" },
      "high",
    );
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});
