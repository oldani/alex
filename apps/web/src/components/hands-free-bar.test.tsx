// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { Phase } from "@/features/voice/machine";
import { HandsFreeBar } from "./hands-free-bar";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;
afterEach(async () => {
  await act(async () => root?.unmount());
  container.remove();
});

async function render(phase: Phase) {
  document.body.append(container);
  root = createRoot(container);
  const cancel = vi.fn();
  await act(async () =>
    root.render(
      <HandsFreeBar
        phase={phase}
        level={0.1}
        unsent=""
        cancel={cancel}
        off={() => {}}
        retry={() => {}}
        stopSpeaking={() => {}}
      />,
    ),
  );
  return cancel;
}

const phases: Array<[Phase, string, string[]]> = [
  [
    { kind: "preparing", stage: "build" },
    "Building the voice helper…",
    ["Off"],
  ],
  [
    { kind: "preparing", stage: "download", progress: 0.42 },
    "Downloading voice models… 42%",
    ["Off"],
  ],
  [{ kind: "preparing", stage: "compile" }, "Preparing voice models…", ["Off"]],
  [
    { kind: "preparing", stage: "connecting" },
    "Connecting hands-free…",
    ["Off"],
  ],
  [{ kind: "listening" }, "Listening", ["Off"]],
  [
    { kind: "hearing", carry: "", voicing: true, awaiting: 0 },
    "Listening…",
    ["Off"],
  ],
  [
    { kind: "pending", text: "rename the hook", deadline: 1500 },
    "Sending…",
    ["Cancel"],
  ],
  [{ kind: "working" }, "Agent working…", ["Off"]],
  [{ kind: "speaking", id: "one" }, "Speaking…", ["Stop"]],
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
  const cancel = await render({
    kind: "pending",
    text: "rename the hook",
    deadline: 1500,
  });
  expect(container.querySelector('[role="status"]')?.textContent).toContain(
    "rename the hook",
  );
  await act(async () => container.querySelector("button")?.click());
  expect(cancel).toHaveBeenCalledOnce();
});
