// @vitest-environment happy-dom
import { act, createRef } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ComposerInput } from "./composer-input";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("leaves Return to the textarea on touch-first devices, even with a suggestion open", async () => {
  const nativeMatchMedia = window.matchMedia.bind(window);
  let coarse = true;
  const media = vi.spyOn(window, "matchMedia").mockImplementation((query) => {
    const result = nativeMatchMedia(query);
    if (query === "(pointer: coarse)") {
      Object.defineProperty(result, "matches", { value: coarse });
    }
    return result;
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const inputRef = createRef<HTMLTextAreaElement>();
  const onKeyDown = vi.fn();
  const onCommand = vi.fn();
  const render = (value: string) =>
    act(async () =>
      root.render(
        <ComposerInput
          value={value}
          onChange={vi.fn()}
          inputRef={inputRef}
          source={{ conversationId: "example" }}
          resources={undefined}
          onKeyDown={onKeyDown}
          onCommand={onCommand}
          disabled={false}
        />,
      ),
    );
  const enter = () =>
    new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    });
  try {
    await render("Hello");
    const textarea = inputRef.current;
    if (!textarea) throw new Error("Missing composer textarea");
    const mobileReturn = enter();
    await act(async () => textarea.dispatchEvent(mobileReturn));
    expect(mobileReturn.defaultPrevented).toBe(false);
    expect(onKeyDown).not.toHaveBeenCalled();

    await render("/tree");
    const returnWithSuggestion = enter();
    await act(async () => textarea.dispatchEvent(returnWithSuggestion));
    expect(returnWithSuggestion.defaultPrevented).toBe(false);
    expect(onCommand).not.toHaveBeenCalled();
    expect(onKeyDown).not.toHaveBeenCalled();

    coarse = false;
    const desktopEnter = enter();
    await act(async () => textarea.dispatchEvent(desktopEnter));
    expect(desktopEnter.defaultPrevented).toBe(true);
    expect(onCommand).toHaveBeenCalledWith("tree", "");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    media.mockRestore();
  }
});
