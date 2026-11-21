// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { Mode, Phase } from "@/features/voice/machine";
import { HandsFreeBar } from "./hands-free-bar";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;
afterEach(async () => {
  await act(async () => root?.unmount());
  container.remove();
});

async function render(phase: Phase, mode: Mode = "wake") {
  document.body.append(container);
  root = createRoot(container);
  const cancel = vi.fn();
  const talk = vi.fn();
  await act(async () =>
    root.render(
      <HandsFreeBar
        phase={phase}
        mode={mode}
        talking={false}
        setMode={() => {}}
        talk={talk}
        level={0.1}
        unsent=""
        cancel={cancel}
        off={() => {}}
        retry={() => {}}
        stopSpeaking={() => {}}
      />,
    ),
  );
  return { cancel, talk };
}

const modes = ["Wake word", "Push to talk"];

const phases: Array<[Phase, string, string[]]> = [
  [
    { kind: "preparing", stage: "build" },
    "Building the voice helper…",
    [...modes, "Off"],
  ],
  [
    { kind: "preparing", stage: "download", progress: 0.42 },
    "Downloading voice models… 42%",
    [...modes, "Off"],
  ],
  [
    { kind: "preparing", stage: "compile" },
    "Preparing voice models…",
    [...modes, "Off"],
  ],
  [
    { kind: "preparing", stage: "connecting" },
    "Connecting hands-free…",
    [...modes, "Off"],
  ],
  [{ kind: "listening" }, "Say “Alex…”", [...modes, "Off"]],
  [
    {
      kind: "hearing",
      carry: "",
      voicing: true,
      awaiting: 0,
      addressed: true,
    },
    "Listening…",
    [...modes, "Off"],
  ],
  [
    { kind: "pending", text: "rename the hook", deadline: 1500 },
    "Sending…",
    [...modes, "Cancel"],
  ],
  [{ kind: "working" }, "Agent working…", [...modes, "Off"]],
  [{ kind: "speaking", id: "one" }, "Speaking…", [...modes, "Stop"]],
  [
    { kind: "failed", message: "Couldn't open the microphone." },
    "Couldn't open the microphone.",
    ["Try again", "Off"],
  ],
];

it.each(phases)("shows the controls for %j", async (phase, label, buttons) => {
  await render(phase);
  const status = container.querySelector('[role="status"]');
  expect(status?.textContent).toContain(label);
  expect(status?.getAttribute("aria-live")).toBe("polite");
  expect(
    Array.from(
      container.querySelectorAll("button"),
      (button) => button.textContent,
    ),
  ).toEqual(buttons);
  if (phase.kind === "listening" || phase.kind === "hearing")
    expect(
      container.querySelector("progress")?.getAttribute("aria-hidden"),
    ).toBe("true");
});

it("shows the transcript and lets the owner cancel", async () => {
  const { cancel } = await render({
    kind: "pending",
    text: "rename the hook",
    deadline: 1500,
  });
  expect(container.querySelector('[role="status"]')?.textContent).toContain(
    "rename the hook",
  );
  const button = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Cancel",
  );
  await act(async () => button?.click());
  expect(cancel).toHaveBeenCalledOnce();
});

it("talks only while the owner holds the button", async () => {
  const { talk } = await render({ kind: "working" }, "push");
  const hold = container.querySelector("button");
  expect(hold?.textContent).toBe("Hold to talk");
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
