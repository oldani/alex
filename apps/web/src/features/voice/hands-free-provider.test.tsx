// @vitest-environment happy-dom
import { act, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { HandsFreeProvider, useComposerVoice } from "./hands-free-provider";

const { startMic, closeMic, hold } = vi.hoisted(() => ({
  startMic: vi.fn(),
  closeMic: vi.fn(),
  hold: vi.fn(),
}));
vi.mock("@/lib/chord", () => ({
  useOptionalHold: (_contract: unknown, params: unknown) => {
    if (params) hold(params);
  },
}));
vi.mock("./session", async (load) => {
  const { HandsFreeSession } = await load<typeof import("./session")>();
  return {
    HandsFreeSession: class extends HandsFreeSession {
      override async start() {
        startMic();
      }
      override dispose() {
        closeMic();
        super.dispose();
      }
    },
  };
});

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function Probe() {
  const voice = useComposerVoice();
  return (
    <button type="button" onClick={voice.toggle}>
      {voice.on ? "On" : "Off"}
    </button>
  );
}

it("starts voice without a worker, keeps it for the conversation the draft starts, and stops it on navigation", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const draft = {
    id: undefined,
    working: false,
    starting: false,
    replica: undefined,
    stop: async () => false,
  };
  const send = async () => true;
  const render = (
    nextId: string,
    active: ComponentProps<typeof HandsFreeProvider>["active"],
  ) =>
    act(async () =>
      root.render(
        <HandsFreeProvider
          nextId={nextId}
          unavailable={false}
          active={active}
          send={send}
          disabledReason=""
        >
          <Probe />
        </HandsFreeProvider>,
      ),
    );

  try {
    await render("draft", draft);
    await act(async () => host.querySelector("button")?.click());
    expect(host.textContent).toBe("On");
    expect(hold).not.toHaveBeenCalled();

    await render("next-draft", {
      ...draft,
      id: "draft",
      working: true,
      starting: true,
    });
    expect(host.textContent).toBe("On");
    expect(hold).toHaveBeenCalledWith({ conversation: "draft" });
    expect(startMic).toHaveBeenCalledTimes(1);
    expect(closeMic).not.toHaveBeenCalled();

    await render("next-draft", { ...draft, id: "another" });
    expect(host.textContent).toBe("Off");
    expect(closeMic).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
  }
});
