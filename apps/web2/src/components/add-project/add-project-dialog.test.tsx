import { screen, waitFor } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { renderApp } from "@/test/render-app";

const pathField = () =>
  screen.getByRole("combobox", { name: "Folder path" }) as HTMLInputElement;

async function open() {
  const user = userEvent.setup();
  const opener = await screen.findByRole("button", { name: "Add project" });
  await user.click(opener);
  await waitFor(() => expect(pathField()).toHaveFocus());
  return { user, opener };
}

describe("Add project", () => {
  test("Enter goes into a folder, and an existing project can be selected", async () => {
    const { fx, history } = renderApp({ path: "/?project=none" });
    const { user } = await open();
    expect(
      await screen.findByRole("option", { name: /Documents/ }),
    ).toBeInTheDocument();
    await user.keyboard("Doc{Enter}");
    await waitFor(() => expect(pathField().value).toBe("~/Documents/"));
    await user.keyboard("repos/sofi");
    await screen.findByRole("option", { name: /sofi/ });
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(
      await screen.findByText("sofi is already a project."),
    ).toBeInTheDocument();
    expect(fx.calls("projects.add")).toEqual([
      ["/Users/owner/Documents/repos/sofi"],
    ]);

    await user.click(
      screen.getByRole("button", { name: "Select existing project" }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("combobox", { name: "Folder path" }),
      ).not.toBeInTheDocument(),
    );
    expect(history.get()).toBe("/?project=sofi");
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Project: sofi. Change project" }),
      ).toHaveFocus(),
    );
  });

  test("Esc closes it and returns focus to the opener", async () => {
    renderApp();
    const { user, opener } = await open();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(opener).toHaveFocus());
  });
});
