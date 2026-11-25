// @vitest-environment happy-dom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { DiscardDialog, type DiscardRequest } from "./discard-dialog";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const request: DiscardRequest = { paths: ["src/a.ts"], scope: "unstaged" };
let ask: (request: DiscardRequest) => void = () => {};
function Harness({ discard }: { discard: () => Promise<unknown> }) {
  const [shown, setShown] = useState<DiscardRequest | null>(null);
  ask = setShown;
  return (
    <DiscardDialog
      request={shown}
      deleted={0}
      working={false}
      discard={discard}
      onClose={() => setShown(null)}
    />
  );
}

it("discards only after the owner confirms", async () => {
  const discard = vi.fn(async () => null);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const click = (label: string) =>
    act(async () => {
      const button = [...document.querySelectorAll("button")].find(
        (element) => element.textContent === label,
      );
      if (!button) throw new Error(`Button not found: ${label}`);
      button.click();
    });
  try {
    await act(async () => root.render(<Harness discard={discard} />));
    await act(async () => ask(request));
    expect(
      document.querySelector('[role="alertdialog"]')?.textContent,
    ).toContain("Discard changes to a.ts?");
    await click("Cancel");
    expect(discard).not.toHaveBeenCalled();

    await act(async () => ask(request));
    await click("Discard");
    expect(discard).toHaveBeenCalledTimes(1);
    expect(discard).toHaveBeenCalledWith(request);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
