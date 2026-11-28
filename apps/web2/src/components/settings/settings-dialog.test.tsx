import { PluginError } from "@earendil-works/chord";
import { screen, waitFor, within } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { present } from "@/test/present";
import { renderApp } from "@/test/render-app";

async function openSettings(section?: string) {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Settings" }));
  const dialog = await screen.findByRole("dialog", { name: "Settings" });
  if (section)
    await user.click(within(dialog).getByRole("tab", { name: section }));
  return { user, dialog };
}

describe("Settings", () => {
  test("a General switch saves at once and rolls back when refused", async () => {
    const { fx } = renderApp();
    const { user, dialog } = await openSettings();
    const compaction = within(dialog).getByRole("switch", {
      name: "Automatic compaction",
    });
    expect(compaction).toHaveAttribute("aria-checked", "true");

    await user.click(compaction);
    await waitFor(() =>
      expect(fx.calls("settings.set")).toEqual([
        [{ key: "compaction", value: false }],
      ]),
    );
    await waitFor(() =>
      expect(compaction).toHaveAttribute("aria-checked", "false"),
    );

    fx.answer("settings.set", () => {
      throw new PluginError("forbidden", "Settings are read-only here.");
    });
    await user.click(compaction);
    expect(
      await within(dialog).findByText("Settings are read-only here."),
    ).toBeInTheDocument();
    expect(compaction).toHaveAttribute("aria-checked", "false");
  });

  test("removing a worktree with losses asks first, and Cancel removes nothing", async () => {
    const { fx } = renderApp();
    const losses = { changes: 3, ignored: 1, uniqueCommits: 2 };
    fx.answer("worktrees.status", () => ({
      ...losses,
      head: fx.state.worktrees[0]?.branch ?? null,
    }));
    const { user, dialog } = await openSettings("Worktrees");
    const branch = present(fx.state.worktrees[0], "worktree").branch;

    await user.click(
      within(dialog).getByRole("button", { name: `Remove ${branch}` }),
    );
    const ask = await screen.findByRole("alertdialog", {
      name: "Remove worktree?",
    });
    expect(
      await within(ask).findByText("3 uncommitted changes will be lost."),
    ).toBeInTheDocument();
    await user.click(within(ask).getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(fx.calls("worktrees.remove")).toHaveLength(0);

    await user.click(
      within(dialog).getByRole("button", { name: `Remove ${branch}` }),
    );
    const again = await screen.findByRole("alertdialog", {
      name: "Remove worktree?",
    });
    await user.click(
      await within(again).findByRole("button", {
        name: "Discard changes and remove",
      }),
    );
    await waitFor(() =>
      expect(fx.calls("worktrees.remove")).toEqual([
        [
          {
            id: fx.calls("worktrees.status")[1]?.[0],
            deleteBranch: false,
            confirmed: losses,
          },
        ],
      ]),
    );
  });

  test("Sign out everywhere asks first", async () => {
    const { fx } = renderApp();
    const { user, dialog } = await openSettings("Devices");
    await user.click(
      within(dialog).getByRole("button", { name: "Sign out everywhere" }),
    );
    const ask = await screen.findByRole("alertdialog", {
      name: "Sign out all devices?",
    });
    expect(fx.calls("devices.signOutAll")).toHaveLength(0);
    await user.click(within(ask).getByRole("button", { name: "Sign out all" }));
    await waitFor(() => expect(fx.calls("devices.signOutAll")).toHaveLength(1));
  });

  test("a sign-in prompt sends its answer, and leaving a running sign-in cancels it", async () => {
    const { fx } = renderApp();
    const { user, dialog } = await openSettings("Providers");
    await user.click(
      within(dialog).getByRole("button", { name: /^Anthropic/ }),
    );
    await user.click(
      await within(dialog).findByRole("button", {
        name: "Sign in with Claude Pro or Max",
      }),
    );
    const code = await within(dialog).findByLabelText(
      "Paste the code from the sign-in page",
    );
    await user.type(code, "abc123");
    await user.click(within(dialog).getByRole("button", { name: "Continue" }));
    await waitFor(() =>
      expect(fx.calls("login.answer")).toEqual([["code", "abc123"]]),
    );
    await within(dialog).findByText("Signed in to Anthropic.");
    expect(fx.calls("login.cancel")).toHaveLength(0);

    await user.click(within(dialog).getByRole("button", { name: "Back" }));
    await user.click(
      await within(dialog).findByRole("button", {
        name: "Sign in with Claude Pro or Max",
      }),
    );
    await within(dialog).findByLabelText(
      "Paste the code from the sign-in page",
    );
    await user.click(within(dialog).getByRole("button", { name: "Back" }));
    await waitFor(() => expect(fx.calls("login.cancel")).toHaveLength(1));
  });
});
