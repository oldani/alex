import type { ProviderStatus } from "@plugins/providers/contract";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@solidjs/testing-library";
import { createAgent } from "@ui-sdk/solid/agent";
import { createSignal, flush } from "solid-js";
import { expect, it, vi } from "vitest";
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

it("offers sign-in only when needed and confirms disconnecting a provider", async () => {
  const disconnected: ProviderStatus = {
    id: "test",
    name: "Test provider",
    methods: [{ type: "oauth", name: "Test account", loginLabel: "Sign in" }],
  };
  const connected: ProviderStatus = { ...disconnected, stored: "oauth" };
  const [provider, setProvider] = createSignal(connected);
  const logout = vi.fn(async () => {
    setProvider(disconnected);
  });
  render(() => {
    const dialogs = createDialogs({ closeDrawers: () => {} });
    const state = {
      dialogs,
      layout: { isPhone: () => false },
      data: {
        providers: {
          statuses: () => [provider()],
          models: () => [],
          logout,
          usage: async () => ({ status: "unsupported" }),
        },
      },
    } as unknown as AppState;
    return (
      <AppStateContext value={state}>
        <button
          onClick={() => dialogs.openSettings("providers", { instant: true })}
        >
          Open providers
        </button>
        <SettingsDialog />
      </AppStateContext>
    );
  });

  fireEvent.click(screen.getByRole("button", { name: "Open providers" }));
  fireEvent.click(await screen.findByRole("button", { name: /Test provider/ }));
  flush();
  expect(screen.queryByRole("button", { name: "Sign in" })).toBeNull();
  screen.getByRole("button", { name: "Refresh models" });

  setProvider({
    ...connected,
    error: { code: "oauth", message: "Sign-in expired" },
  });
  flush();
  screen.getByRole("button", { name: "Sign in" });
  expect(screen.queryByRole("button", { name: "Refresh models" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Log out" }));
  const confirm = within(
    await screen.findByRole("alertdialog", {
      name: "Disconnect Test provider?",
    }),
  );
  expect(logout).not.toHaveBeenCalled();
  fireEvent.click(confirm.getByRole("button", { name: "Log out" }));
  await waitFor(() => expect(logout).toHaveBeenCalledWith("test"));
  await screen.findByRole("button", { name: "Sign in" });
  expect(screen.queryByRole("button", { name: "Log out" })).toBeNull();
});

it("lets the owner add another device and sign it out without offering to sign out this browser individually", async () => {
  const signOut = vi.fn(async (_id: string) => {});
  const addLink = vi.fn(async () => ({
    url: "https://example.test/owner#invite",
    expires: Date.now() + 60_000,
  }));
  render(() => {
    const dialogs = createDialogs({ closeDrawers: () => {} });
    const state = {
      dialogs,
      layout: { isPhone: () => false },
      now: () => 2000,
      data: {
        devices: {
          devices: () => [
            { id: "current", label: "Laptop", created: 1000, lastUsed: 1000 },
            { id: "other", label: "Phone", created: 1000, lastUsed: 1000 },
          ],
          current: () => "current",
          localOnly: () => false,
          addLink,
          signOut,
        },
      },
    } as unknown as AppState;
    return (
      <AppStateContext value={state}>
        <button
          onClick={() => dialogs.openSettings("devices", { instant: true })}
        >
          Open devices
        </button>
        <SettingsDialog />
      </AppStateContext>
    );
  });

  fireEvent.click(screen.getByRole("button", { name: "Open devices" }));
  const signOutPhone = await screen.findByRole("button", {
    name: "Sign out Phone",
  });
  expect(screen.queryByRole("button", { name: "Sign out Laptop" })).toBeNull();
  fireEvent.click(signOutPhone);
  expect(signOut).toHaveBeenCalledWith("other");

  fireEvent.click(screen.getByRole("button", { name: "Add device" }));
  await screen.findByRole("textbox", { name: "One-time sign-in link" });
  expect(addLink).toHaveBeenCalledWith(location.origin);
});
