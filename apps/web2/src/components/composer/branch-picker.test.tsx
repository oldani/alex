import { PluginError } from "@earendil-works/chord";
import { screen, waitFor } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { renderApp } from "@/test/render-app";

describe("the branch picker", () => {
  test("switches the checkout, keeps a refusal open, and disables a branch used elsewhere", async () => {
    const { fx } = renderApp();
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "Branch: main" }),
    );
    expect(
      await screen.findByRole("option", { name: /fix\/outbox-retry/ }),
    ).toHaveAttribute("aria-disabled", "true");

    fx.answer("checkout.switchBranch", () => {
      throw new PluginError("checkout_failed", "Your changes would be lost.");
    });
    await user.click(screen.getByRole("option", { name: /feat\/new-palette/ }));
    expect(
      await screen.findByText("Your changes would be lost."),
    ).toHaveAttribute("role", "alert");
    expect(
      screen.getByRole("combobox", { name: "Find a branch" }),
    ).toBeInTheDocument();

    fx.answer("checkout.switchBranch", undefined);
    await user.click(screen.getByRole("option", { name: /feat\/new-palette/ }));
    expect(
      await screen.findByRole("button", { name: "Branch: feat/new-palette" }),
    ).toBeInTheDocument();
    expect(fx.calls("checkout.switchBranch").map(([name]) => name)).toEqual([
      "feat/new-palette",
      "feat/new-palette",
    ]);
  });

  test("in a new worktree, picking only sets the base", async () => {
    const { fx } = renderApp();
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: /Current checkout/ }),
    );
    await user.click(
      await screen.findByRole("menuitemradio", { name: /New worktree/ }),
    );
    await user.click(
      await screen.findByRole("button", { name: "Base branch: main" }),
    );
    await user.click(
      await screen.findByRole("option", { name: /docs\/storage-inventory/ }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", {
          name: "Base branch: docs/storage-inventory",
        }),
      ).toBeInTheDocument(),
    );
    expect(fx.calls("checkout.switchBranch")).toHaveLength(0);

    // The base belongs to that project: another project's worktree starts from its own branch.
    await user.click(
      screen.getByRole("button", { name: "Project: alex. Change project" }),
    );
    await user.click(
      await screen.findByRole("menuitemradio", { name: /^sofi/ }),
    );
    expect(
      await screen.findByRole("button", { name: "Base branch: main" }),
    ).toBeInTheDocument();
  });
});
