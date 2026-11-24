// @vitest-environment happy-dom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ReviewForm, type Step } from "./review-form";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const hash = "a".repeat(40);
function Harness({ onStart }: { onStart: () => void }) {
  const [step, setStep] = useState<Step>("summary");
  return (
    <ReviewForm
      changes={2}
      commits={{
        list: [
          { hash, short: "aaaaaaa", author: "A", time: 0, subject: "One" },
        ],
        error: undefined,
        more: false,
        loadMore: () => {},
      }}
      branches={{ value: undefined, error: undefined }}
      base="main"
      initial={{
        target: { kind: "uncommitted" },
        instructions: "",
        autoReport: false,
      }}
      model={null}
      working={false}
      pending={false}
      error=""
      mobile
      step={step}
      onStepChange={setStep}
      onStart={onStart}
    />
  );
}

it("keeps the instructions and the target when a picker step goes back", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const onStart = vi.fn();
  const button = (name: string) => {
    const found = [...container.querySelectorAll("button")].find(
      (each) =>
        each.getAttribute("aria-label") === name ||
        each.textContent?.startsWith(name),
    );
    if (!found) throw new Error(`Missing button ${name}`);
    return found;
  };
  const textarea = () => {
    const found = container.querySelector("textarea");
    if (!found) throw new Error("Missing instructions");
    return found;
  };
  try {
    await act(async () => root.render(<Harness onStart={onStart} />));
    // Typed as React sees it: the native setter, then an input event.
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )?.set;
      set?.call(textarea(), "Focus on mobile");
      textarea().dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("Commit").click());
    expect(container.querySelector("textarea")).toBeNull();
    await act(async () => button("Back to review").click());
    expect(textarea().value).toBe("Focus on mobile");
    expect(button("Uncommitted changes").getAttribute("aria-pressed")).toBe(
      "true",
    );

    // Picking a commit returns to the summary with it selected; starting sends both.
    await act(async () => button("Commit").click());
    const item = container.querySelector<HTMLElement>("[cmdk-item]");
    await act(async () => item?.click());
    expect(button("Commit").getAttribute("aria-pressed")).toBe("true");
    await act(async () => button("Start review").click());
    expect(onStart).toHaveBeenCalledWith(
      { kind: "commit", ref: hash },
      "Focus on mobile",
      false,
    );
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
