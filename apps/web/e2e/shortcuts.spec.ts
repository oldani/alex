import { test, expect, type Page } from "@playwright/test";

const mod = process.platform === "darwin" ? "Meta" : "Control";
async function press(page: Page, combo: string) {
  await page.keyboard.press(combo.replaceAll("Mod", mod));
}
const composer = (page: Page) =>
  page.getByRole("textbox", { name: "Message Alex" });
test.beforeEach(async ({ page }) => {
  await page.goto("/?latency=0");
  await expect(composer(page)).toBeVisible();
});

for (const combo of ["Mod+n", "Mod+Shift+o"])
  test("new chat from typing: " + combo, async ({ page }) => {
    await composer(page).fill("Clear this draft");
    await press(page, combo);
    await expect(composer(page)).toHaveValue("");
    await expect(page).toHaveURL(/\/\?project=alex/);
  });

for (const combo of ["Mod+p", "Mod+Shift+p"])
  test("project picker from typing: " + combo, async ({ page }) => {
    await composer(page).focus();
    await press(page, combo);
    await expect(
      page.getByRole("combobox", { name: "Search projects", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("combobox", { name: "Search projects", exact: true }),
    ).toBeHidden();
  });

for (const combo of ["Mod+Shift+n", "Mod+Alt+n"])
  test("folder browser from typing: " + combo, async ({ page }) => {
    await composer(page).focus();
    await press(page, combo);
    await expect(
      page.getByRole("combobox", { name: "Folder path" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("combobox", { name: "Folder path" }),
    ).toBeHidden();
  });

for (const combo of ["Mod+Shift+t", "Mod+Alt+t"])
  test("cycle thinking from typing: " + combo, async ({ page }) => {
    await composer(page).focus();
    for (const level of ["High", "Off", "Low", "Medium"]) {
      await press(page, combo);
      await expect(
        page.getByRole("combobox", { name: "Thinking level" }),
      ).toContainText(level);
    }
  });

test("cycle model, composer focus, search focus, sidebar and palette", async ({
  page,
}) => {
  await composer(page).focus();
  for (const model of ["GPT-5", "Opus 4.1", "Sonnet 4.5"]) {
    await press(page, "Mod+Shift+m");
    await expect(
      page.getByRole("combobox", { name: "Agent model" }),
    ).toContainText(model);
  }
  await composer(page).blur();
  await press(page, "Mod+l");
  await expect(composer(page)).toBeFocused();
  await press(page, "Mod+Shift+f");
  await expect(
    page.getByRole("textbox", { name: "Search threads", exact: true }),
  ).toBeFocused();
  if ((page.viewportSize()?.width ?? 1440) < 768) {
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Sidebar" })).toBeHidden();
    await press(page, "Mod+b");
    await expect(page.getByRole("dialog", { name: "Sidebar" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Sidebar" })).toBeHidden();
  } else {
    await press(page, "Mod+b");
    await expect(
      page.getByRole("textbox", { name: "Search threads", exact: true }),
    ).not.toBeInViewport();
    await press(page, "Mod+b");
    await expect(
      page.getByRole("textbox", { name: "Search threads", exact: true }),
    ).toBeInViewport();
  }
  await press(page, "Mod+k");
  await expect(
    page.getByRole("combobox", {
      name: "Search commands, threads, and projects",
    }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
});

test("previous/next thread, settle shortcut, and settings", async ({
  page,
}) => {
  await composer(page).focus();
  await press(page, "Alt+ArrowDown");
  await expect(page).toHaveURL(/\/t\/1/);
  await press(page, "Alt+ArrowDown");
  await expect(page).toHaveURL(/\/t\/5/);
  await press(page, "Alt+ArrowUp");
  await expect(page).toHaveURL(/\/t\/1/);
  await press(page, "Mod+Shift+Enter");
  await expect(
    page.getByRole("button", { name: "Reopen thread", exact: true }),
  ).toBeVisible();
  await press(page, "Mod+Shift+Enter");
  await expect(
    page.getByRole("button", { name: "Settle thread", exact: true }),
  ).toBeVisible();
  await press(page, "Mod+/");
  await expect(
    page.getByRole("dialog", { name: "Settings & shortcuts" }),
  ).toBeVisible();
  await press(page, "Mod+Shift+m");
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("combobox", { name: "Agent model" }),
  ).toContainText("Sonnet 4.5");
});

test("every waiting-thread digit and alternate, including missing slots", async ({
  page,
}) => {
  for (let index = 4; index <= 9; index++) {
    await press(page, "Mod+" + index);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await press(page, "Mod+Alt+" + index);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
  const ids = ["1", "5", "7"];
  for (let index = 0; index < 6; index++) {
    await composer(page).fill("Waiting thread " + index);
    await composer(page).press("Enter");
    await expect(page).toHaveURL(/\/t\//);
    ids.unshift(new URL(page.url()).pathname.split("/").at(-1) ?? "");
    await page.getByRole("button", { name: "Stop generation" }).click();
    await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
    await press(page, "Mod+Shift+o");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
  for (const alternate of [false, true]) {
    for (let index = 1; index <= 9; index++) {
      await composer(page).focus();
      await press(page, (alternate ? "Mod+Alt+" : "Mod+") + index);
      await expect(page).toHaveURL(new RegExp("/t/" + ids[index - 1] + "\\?"));
    }
  }
});

test("theme bare-letter rules: modifiers, repeat, editable, and menu", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await composer(page).focus();
  await page.keyboard.press("d");
  await expect(page.locator("html")).not.toHaveClass("dark");
  await composer(page).blur();
  for (const combo of ["Shift+d", "Alt+d", "Mod+d"]) {
    await press(page, combo);
    await expect(page.locator("html")).not.toHaveClass("dark");
  }
  await page.keyboard.down("d");
  await expect(page.locator("html")).toHaveClass("dark");
  await page.keyboard.down("d");
  await expect(page.locator("html")).toHaveClass("dark");
  await page.keyboard.up("d");
  await page.getByRole("combobox", { name: "Agent model" }).click();
  await expect(
    page.getByRole("option", { name: "Sonnet 4.5", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("d");
  await expect(page.locator("html")).toHaveClass("dark");
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    const element = document.createElement("div");
    element.contentEditable = "true";
    element.id = "editable";
    document.body.append(element);
    element.focus();
  });
  await page.keyboard.press("d");
  await expect(page.locator("html")).toHaveClass("dark");
  await page.locator("#editable").evaluate((element) => element.remove());
  await page.keyboard.press("d");
  await expect(page.locator("html")).not.toHaveClass("dark");
});

test("Escape stops only inside composer and shortcuts pause in modals", async ({
  page,
}) => {
  await composer(page).fill("Run and stop");
  await composer(page).press("Enter");
  await expect(
    page.getByRole("button", { name: "Stop generation" }),
  ).toBeVisible();
  await composer(page).blur();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Stop generation" }),
  ).toBeVisible();
  await press(page, "Mod+k");
  await expect(
    page.getByRole("combobox", {
      name: "Search commands, threads, and projects",
    }),
  ).toBeVisible();
  for (const combo of [
    "Mod+Shift+o",
    "Mod+Shift+n",
    "Mod+Alt+n",
    "Mod+b",
    "Mod+p",
    "Mod+Shift+m",
    "Mod+Shift+t",
    "Mod+l",
    "Mod+Shift+f",
    "Alt+ArrowDown",
    "Mod+1",
    "Mod+Shift+Enter",
    "Mod+/",
  ]) {
    await press(page, combo);
    await expect(
      page.getByRole("dialog", { name: "Command palette" }),
    ).toBeVisible();
  }
  await page.keyboard.press("Escape");
  await press(page, "Mod+l");
  await page.keyboard.press("Escape");
  await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
});
