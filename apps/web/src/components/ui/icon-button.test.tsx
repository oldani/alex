import { render, screen } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { expect, it } from "vitest";
import { IconButton } from "./icon-button";

it("names the button with its label and shows the hint, such as why it's disabled", () => {
  render(() => (
    <IconButton label="Send" hint="Choose a model first" disabled>
      <svg />
    </IconButton>
  ));
  flush();
  const button = screen.getByRole("button", { name: "Send" });
  const tooltip = document.getElementById(
    button.getAttribute("aria-describedby") ?? "",
  );
  expect(tooltip?.textContent).toBe("Choose a model first");
});
