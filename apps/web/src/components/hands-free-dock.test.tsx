// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { Mode, Phase } from "@/features/voice/machine";
import { HandsFreeDock } from "./hands-free-dock";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;
afterEach(async () => {
  await act(async () => root?.unmount());
  container.remove();
});

async function render(phase: Phase, mode: Mode) {
  document.body.append(container);
  root = createRoot(container);
  const actions = {
    talk: vi.fn(),
    cancel: vi.fn(),
    stopSpeaking: vi.fn(),
  };
  await act(async () =>
    root.render(
      <HandsFreeDock
        phase={phase}
        mode={mode}
        talking={false}
        level={0}
        unsent=""
        setMode={() => {}}
        retry={() => {}}
        typeInstead={() => {}}
        {...actions}
      />,
    ),
  );
  const button = (name: string) =>
    container.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
  return { ...actions, button };
}

it("talks only while the owner holds the button", async () => {
  const { talk, button } = await render({ kind: "working" }, "push");
  const hold = button("Hold to steer");
  const press = (type: string) =>
    act(async () => {
      hold?.dispatchEvent(
        new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1 }),
      );
    });
  await press("pointerdown");
  expect(talk).toHaveBeenLastCalledWith(true);
  await press("pointerup");
  expect(talk).toHaveBeenLastCalledWith(false);
});

it("in wake mode, a tap stops the spoken answer instead of starting a turn", async () => {
  const { talk, stopSpeaking, button } = await render(
    { kind: "speaking", id: "one", text: "Tests pass." },
    "wake",
  );
  expect(container.querySelector('[role="status"]')?.textContent).toContain(
    "Tests pass.",
  );
  await act(async () => button("Tap to stop")?.click());
  expect(stopSpeaking).toHaveBeenCalledOnce();
  expect(talk).not.toHaveBeenCalled();
});

it("shows the pending transcript and lets the owner cancel", async () => {
  const { cancel } = await render(
    { kind: "pending", text: "rename the hook", deadline: 1500 },
    "wake",
  );
  expect(container.querySelector('[role="status"]')?.textContent).toContain(
    "rename the hook",
  );
  const cancelButton = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Cancel",
  );
  await act(async () => cancelButton?.click());
  expect(cancel).toHaveBeenCalledOnce();
});
