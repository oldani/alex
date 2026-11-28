import { screen, waitFor, within } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import { For } from "solid-js";
import { describe, expect, test, vi } from "vitest";
import { present } from "@/test/present";
import { renderApp } from "@/test/render-app";

vi.mock("@/components/pierre/code-diff", () => ({
  CodeDiff: (props: { label: string }) => <div aria-label={props.label} />,
}));
vi.mock("@/components/pierre/code-file", () => ({
  CodeFile: (props: { label: string }) => <div aria-label={props.label} />,
}));
vi.mock("@/components/pierre/file-tree", () => ({
  FileTree: (props: { paths: readonly string[]; label: string }) => (
    <ul aria-label={props.label}>
      <For each={props.paths}>{(path) => <li>{path}</li>}</For>
    </ul>
  ),
}));

const panel = () =>
  screen.getByRole("complementary", { name: "Files and changes" });
const section = (title: string) =>
  present(
    within(panel())
      .getAllByText(title)
      .map((label) => label.closest<HTMLElement>("[data-slot=collapsible]"))
      .find(Boolean),
    `${title} section`,
  );

describe("the side panel", () => {
  test("a partly staged file shows in both lists, and its diff stages and goes back", async () => {
    const { fx } = renderApp();
    await within(panel()).findAllByText("Staged");
    const user = userEvent.setup();
    expect(
      within(section("Staged")).getByRole("button", {
        name: "composer.tsx, staged",
      }),
    ).toBeInTheDocument();
    const row = within(section("Changes")).getByRole("button", {
      name: "composer.tsx, not staged",
    });
    await user.click(row);
    const back = await within(panel()).findByRole("button", { name: "Back" });
    await waitFor(() => expect(back).toHaveFocus());
    expect(within(panel()).getByText("Not staged")).toBeInTheDocument();

    await user.click(within(panel()).getByRole("button", { name: "Stage" }));
    await within(panel()).findByRole("button", { name: "Unstage all" });
    expect(fx.calls("checkout.stage")).toEqual([
      [["apps/web/src/components/composer.tsx"]],
    ]);
    expect(
      within(panel()).queryByRole("button", {
        name: "composer.tsx, not staged",
      }),
    ).not.toBeInTheDocument();
  });

  test("Discard acts at once and says so", async () => {
    const { fx } = renderApp();
    await within(panel()).findByRole("button", { name: "Stage all" });
    const user = userEvent.setup();
    const row = present(
      within(section("Changes"))
        .getByRole("button", { name: "architecture.md, not staged" })
        .closest("li"),
      "architecture.md row",
    );
    await user.click(
      within(row).getByRole("button", { name: "Discard changes" }),
    );
    await screen.findByText("Discarded changes to architecture.md");
    expect(fx.calls("checkout.discard")).toEqual([[["docs/architecture.md"]]]);
  });

  test("with nothing staged it commits all on Cmd+Enter, and Back returns to the commit row", async () => {
    const { fx } = renderApp({
      fixtures: (f) => {
        for (const change of f.checkouts.alex?.changes ?? []) {
          change.unstaged ??=
            change.staged === "added" ? "untracked" : change.staged;
          change.staged = null;
        }
      },
    });
    const user = userEvent.setup();
    const commitAll = await within(panel()).findByRole("button", {
      name: /Commit all/,
    });
    expect(
      within(panel()).getByText("Nothing staged · commits all 5"),
    ).toBeInTheDocument();
    await user.click(within(panel()).getByLabelText("Commit message"));
    await user.keyboard("Ship the palette{Meta>}{Enter}{/Meta}");
    await waitFor(() =>
      expect(fx.calls("checkout.createCommit")).toEqual([
        [{ message: "Ship the palette", all: true }],
      ]),
    );
    await screen.findByText(/^Committed [0-9a-f]{7} · Ship the palette$/);
    expect(commitAll).not.toBeInTheDocument();

    const commit = await within(section("Commits")).findByRole("button", {
      name: /Ship the palette/,
    });
    await user.click(commit);
    const back = await within(panel()).findByRole("button", { name: "Back" });
    await user.click(back);
    await waitFor(() =>
      expect(
        within(section("Commits")).getByRole("button", {
          name: /Ship the palette/,
        }),
      ).toHaveFocus(),
    );
  });
});
