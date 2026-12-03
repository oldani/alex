import type { ProviderStatus } from "@plugins/providers/contract";
import { fireEvent, render, screen } from "@solidjs/testing-library";
import { createAgent } from "@ui-sdk/solid/agent";
import { flush } from "solid-js";
import { expect, it } from "vitest";
import { AppStateContext, type AppState } from "@/state/app-state";
import { createDialogs } from "@/state/dialogs";
import { SettingsDialog } from "./settings-dialog";

it("backs out of phone settings one page at a time and restores focus to each opener", async () => {
  const provider: ProviderStatus = {
    id: "test",
    name: "Test provider",
    methods: [],
  };
  render(() => {
    const dialogs = createDialogs({ closeDrawers: () => {} });
    const state = {
      dialogs,
      layout: { isPhone: () => true },
      data: { providers: { statuses: () => [provider], models: () => [] } },
    } as unknown as AppState;
    return (
      <AppStateContext value={state}>
        <button
          id="toggle-sidebar"
          onClick={() => dialogs.openSettings(null, { instant: true })}
        >
          Open settings
        </button>
        <SettingsDialog />
      </AppStateContext>
    );
  });

  const opener = screen.getByRole("button", { name: "Open settings" });
  opener.focus();
  fireEvent.click(opener);
  flush();
  await screen.findByRole("dialog", { name: "Settings" });
  await createAgent().act({ steps: [{ ref: "Providers", action: "press" }] });
  flush();
  expect(document.activeElement).toBe(
    screen.getByRole("heading", { name: "Providers" }),
  );

  const pressEscape = () => {
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    });
    flush();
  };
  const row = screen.getByRole("button", { name: /Test provider/ });
  row.focus();
  fireEvent.click(row);
  flush();
  screen.getByRole("heading", { name: "Test provider" });

  pressEscape();
  expect(document.activeElement).toBe(row);
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  flush();
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Providers" }),
  );
  pressEscape();
  expect(screen.queryByRole("dialog", { name: "Settings" })).toBeNull();
});
