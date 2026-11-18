// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { deleteSettledConversations } from "@/features/conversations/commands";
import { DeleteSettledConversations } from "./delete-settled-conversations";

vi.mock("@/features/conversations/commands", () => ({
  deleteSettledConversations: vi.fn(),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("requires confirmation and shows the number deleted after a retry", async () => {
  const remove = vi.mocked(deleteSettledConversations);
  remove.mockRejectedValueOnce(new Error("Disconnected"));
  remove.mockResolvedValueOnce({ deleted: 2 });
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
    await act(async () => root.render(<DeleteSettledConversations />));
    await click("Delete all settled…");
    expect(
      document.querySelector('[role="alertdialog"]')?.textContent,
    ).toContain("across all projects");
    await click("Cancel");
    expect(remove).not.toHaveBeenCalled();

    await click("Delete all settled…");
    await click("Delete all settled");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      "Couldn’t finish deleting",
    );
    await click("Try again");
    expect(remove).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "Deleted 2 settled conversations.",
    );
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
