import { render, screen } from "@solidjs/testing-library";
import { useShortcut } from "@ui-sdk/solid/shortcuts";
import { createSignal, flush } from "solid-js";
import { expect, it } from "vitest";
import { PanelAside } from "./panel-aside";

it("keeps its frame in full screen, pauses the page's shortcuts, and Escape goes back", async () => {
  const [full, setFull] = createSignal(false);
  let navigated = 0;
  render(() => {
    useShortcut("alt+ArrowDown", () => void (navigated += 1), {
      allowInInput: true,
    });
    return (
      <div>
        <button>Page</button>
        <PanelAside
          full={full()}
          label="Files and changes"
          onExit={() => setFull(false)}
        >
          <iframe title="Artifact page" />
          <button>Exit full screen</button>
        </PanelAside>
      </div>
    );
  });
  const frame = screen.getByTitle("Artifact page");
  const press = (key: string, altKey = false) =>
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key, altKey, bubbles: true }),
    );
  screen.getByRole("complementary", { name: "Files and changes" });

  const toggle = screen.getByRole("button", { name: "Exit full screen" });
  toggle.focus();
  setFull(true);
  flush();
  const dialog = await screen.findByRole("dialog", { name: "Artifact" });
  expect(dialog.contains(frame)).toBe(true);
  expect(document.activeElement).toBe(toggle);
  press("ArrowDown", true);
  expect(navigated).toBe(0);

  press("Escape");
  flush();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByTitle("Artifact page")).toBe(frame);
  screen.getByRole("button", { name: "Page" }).focus();
  press("ArrowDown", true);
  expect(navigated).toBe(1);
});
