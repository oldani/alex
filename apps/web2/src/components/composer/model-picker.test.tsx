import { screen, waitFor, within } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { renderApp } from "@/test/render-app";

test("arrows pick a model and its level, Enter uses both, and reopening starts fresh", async () => {
  const { fx } = renderApp();
  const user = userEvent.setup();
  const trigger = await screen.findByRole("button", {
    name: "Model: Claude Opus 5.5 high",
  });
  await user.click(trigger);
  const search = await screen.findByRole("combobox", { name: "Find a model" });
  await waitFor(() => expect(search).toHaveFocus());
  await user.keyboard("{ArrowDown}{ArrowRight}");
  // Sonnet thinks at most "high": → can't go past it, ← steps down.
  await user.keyboard("{ArrowLeft}");
  const sonnet = screen.getByRole("option", { name: /Claude Sonnet 5/ });
  expect(within(sonnet).getByText("medium")).toBeInTheDocument();
  await user.keyboard("{Enter}");

  expect(
    await screen.findByRole("button", {
      name: "Model: Claude Sonnet 5 medium",
    }),
  ).toBeInTheDocument();
  await waitFor(() => expect(fx.calls("settings.set")).toHaveLength(1));
  expect(fx.calls("settings.set")[0]?.[0]).toEqual({
    key: "thinkingByModel",
    value: [
      { provider: "anthropic", modelId: "claude-sonnet-5", thinking: "medium" },
    ],
  });

  await user.click(
    screen.getByRole("button", { name: "Model: Claude Sonnet 5 medium" }),
  );
  await user.keyboard("{ArrowUp}{ArrowLeft}{Escape}");
  await user.click(
    screen.getByRole("button", { name: "Model: Claude Sonnet 5 medium" }),
  );
  const opus = await screen.findByRole("option", { name: /Claude Opus 5.5/ });
  expect(within(opus).getByText("high")).toBeInTheDocument();
  expect(
    screen.getByRole("option", { name: /Claude Sonnet 5/ }),
  ).toHaveAttribute("aria-selected", "true");
});
