import { test, expect, type Page } from "@playwright/test";

const mod = process.platform === "darwin" ? "Meta" : "Control";
const key = (combo: string) => combo.replaceAll("Mod", mod);
async function press(page: Page, combo: string) {
  await page.keyboard.press(key(combo));
}
async function sidebar(page: Page) {
  if ((page.viewportSize()?.width ?? 1440) < 768) {
    if (!(await page.locator('[data-mobile="true"][data-open]').count())) {
      await expect(
        page.getByRole("dialog", { name: "Sidebar", exact: true }),
      ).toBeHidden();
      await page
        .getByRole("button", { name: "Toggle sidebar", exact: true })
        .click();
    }
    await expect(page.locator('[data-mobile="true"][data-open]')).toBeVisible();
  } else if (
    !(await page
      .getByRole("textbox", { name: "Search threads", exact: true })
      .isVisible())
  ) {
    await page
      .getByRole("button", { name: "Toggle sidebar", exact: true })
      .click();
  }
}
async function choose(page: Page, title: string) {
  await sidebar(page);
  await page.getByRole("button", { name: title, exact: false }).click();
}
async function selectOption(page: Page, label: string, option: string) {
  await page.getByRole("combobox", { name: label, exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/?latency=0");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("welcome, stable project picker, draft, suggestions, and shared settings", async ({
  page,
}) => {
  const composer = page.getByRole("textbox", { name: "Message Alex" });
  await expect(composer.locator("..")).toHaveCSS("opacity", "1");
  await composer.fill("Keep this draft");
  await selectOption(page, "Agent model", "GPT-5");
  await selectOption(page, "Thinking level", "High");
  const before = await composer.boundingBox();
  await page
    .getByRole("button", { name: "Switch project", exact: true })
    .click();
  await expect(
    page.getByRole("combobox", { name: "Search projects", exact: true }),
  ).toBeFocused();
  expect((await composer.boundingBox())?.y).toBe(before?.y);
  await page
    .getByRole("combobox", { name: "Search projects", exact: true })
    .fill("studio");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("studio");
  await expect(composer).toHaveValue("Keep this draft");
  await page.getByRole("button", { name: "start without a project" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "What should we build?",
  );
  await expect(composer).toHaveValue("Keep this draft");
  await page
    .getByRole("button", { name: "Switch project", exact: true })
    .click();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("combobox", { name: "Search projects", exact: true }),
  ).toBeHidden();
  await choose(page, "Add keyboard navigation");
  await expect(
    page.getByRole("combobox", { name: "Agent model" }),
  ).toContainText("GPT-5");
  await expect(
    page.getByRole("combobox", { name: "Thinking level" }),
  ).toContainText("High");
  await page
    .getByRole("button", { name: "Switch project", exact: true })
    .click();
  await page.getByRole("option", { name: "studio", exact: true }).click();
  await expect(page.getByRole("main")).toContainText("Working in");
  await press(page, "Mod+Shift+o");
  await page
    .getByRole("button", { name: "Build a feature", exact: true })
    .click();
  await expect(composer).toHaveValue(
    "Add keyboard navigation to the command menu.",
  );
});

test("word streaming, partial stop, result, settle/reopen and browser history", async ({
  page,
}) => {
  const composer = page.getByRole("textbox", { name: "Message Alex" });
  await composer.fill("Build a small feature");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page).toHaveURL(/\/t\//);
  await expect(
    page.getByRole("button", { name: "Stop generation" }),
  ).toBeVisible();
  await expect(
    page.locator('[data-slot="bubble-content"]').last(),
  ).toContainText("I’ve");
  await composer.focus();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
  const partial = await page
    .locator('[data-slot="bubble-content"]')
    .last()
    .textContent();
  expect(partial?.length).toBeGreaterThan(0);
  await page.waitForTimeout(1600);
  expect(
    await page.locator('[data-slot="bubble-content"]').last().textContent(),
  ).toBe(partial);
  await composer.fill("Continue");
  await composer.press("Enter");
  await expect(
    page.getByText("Waiting for your review", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Explored context", exact: true })
    .last()
    .click();
  await expect(
    page.getByText("~/Documents/repos/alex", { exact: true }).last(),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Settle thread", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Reopen thread", exact: true }),
  ).toBeVisible();
  await press(page, "Mod+Shift+Enter");
  await expect(
    page.getByRole("button", { name: "Settle thread", exact: true }),
  ).toBeVisible();
  const url = page.url();
  await press(page, "Mod+Shift+o");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(url);
  await page.goForward();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("attachments from picker, paste and drop; remove and send", async ({
  page,
}) => {
  await page
    .getByLabel("Files to attach")
    .setInputFiles({
      name: "context.ts",
      mimeType: "text/plain",
      buffer: Buffer.from("hello"),
    });
  const composer = page.getByRole("textbox", { name: "Message Alex" });
  await composer.evaluate((element) => {
    const transfer = new DataTransfer();
    transfer.items.add(
      new File(["pasted"], "paste.txt", { type: "text/plain" }),
    );
    element.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true }),
    );
  });
  await page.locator("[data-composer] form").evaluate((element) => {
    const transfer = new DataTransfer();
    transfer.items.add(
      new File(["dropped"], "drop.txt", { type: "text/plain" }),
    );
    element.dispatchEvent(
      new DragEvent("drop", { dataTransfer: transfer, bubbles: true }),
    );
  });
  await expect(page.getByText("paste.txt", { exact: true })).toBeVisible();
  await expect(page.getByText("drop.txt", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Remove paste.txt" }).click();
  await expect(page.getByText("paste.txt", { exact: true })).toBeHidden();
  await composer.fill("Review attached context");
  await composer.press("Enter");
  await expect(
    page
      .locator('[data-slot="message"]')
      .getByText("context.ts", { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .locator('[data-slot="message"]')
      .getByText("drop.txt", { exact: true }),
  ).toBeVisible();
});

test("sidebar filters, single tab stop, arrows, groups, and new chat context", async ({
  page,
}) => {
  await sidebar(page);
  const nav = page.getByRole("navigation", { name: "Threads", exact: true });
  await expect(nav.locator("[data-thread][tabindex='0']")).toHaveCount(1);
  await nav.locator("[data-thread]").first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(nav.locator("[data-thread]").nth(1)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(nav.locator("[data-thread]").first()).toBeFocused();
  await page.getByRole("button", { name: /^Working/ }).click();
  await expect(
    page.getByRole("button", { name: /relay-api Handle expired/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: /^Settled/ }).click();
  await expect(
    page.getByRole("button", { name: /Fix the empty project state/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Filter by project" }).click();
  await page
    .getByRole("menuitemcheckbox", { name: "studio", exact: true })
    .click();
  await expect(
    page.getByRole("menuitemcheckbox", { name: "All projects" }),
  ).not.toBeChecked();
  await page
    .getByRole("menuitemcheckbox", { name: "alex", exact: true })
    .click();
  await expect(
    page.getByRole("menuitemcheckbox", { name: "studio", exact: true }),
  ).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(page.getByText("2 projects", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear project filter" }).click();
  await page.getByRole("button", { name: "Filter by project" }).click();
  await page
    .getByRole("menuitemcheckbox", { name: "studio", exact: true })
    .click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "New chat", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("studio");
  await sidebar(page);
  await page.getByRole("button", { name: "Filter by project" }).click();
  await page
    .getByRole("menuitemcheckbox", { name: "studio", exact: true })
    .click();
  await expect(
    page.getByRole("menuitemcheckbox", { name: "All projects" }),
  ).toBeChecked();
  await page
    .getByRole("menuitemcheckbox", { name: "No project", exact: true })
    .click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "New chat", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "What should we build?",
  );
});

test("folder keyboard navigation, hidden folders, full paths, duplicate and draft preservation", async ({
  page,
}) => {
  await page
    .getByRole("textbox", { name: "Message Alex" })
    .fill("Keep my project draft");
  await press(page, "Mod+Shift+n");
  const path = page.getByRole("combobox", { name: "Folder path" });
  await expect(path).toHaveValue("~/");
  await expect(
    page.getByRole("option", { name: ".config", exact: true }),
  ).toBeHidden();
  await path.fill("~/.");
  await expect(
    page.getByRole("option", { name: ".config", exact: true }),
  ).toBeVisible();
  await path.fill("~/Doc");
  await path.press("Tab");
  await expect(path).toHaveValue("~/Documents/");
  await path.press("Backspace");
  await expect(path).toHaveValue("~/");
  await path.fill("~/Documents/repos/alex/");
  await expect(
    page.getByRole("option", { name: "apps", exact: true }),
  ).toBeVisible();
  await press(page, "Mod+Enter");
  await expect(
    page.getByText("This project has already been added.", { exact: true }),
  ).toBeVisible();
  await path.fill("~/Documents/repos/notes");
  await expect(path).toHaveValue("~/Documents/repos/notes/");
  await press(page, "Mod+Enter");
  await expect(path).toBeHidden();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("notes");
  await expect(page.getByRole("textbox", { name: "Message Alex" })).toHaveValue(
    "Keep my project draft",
  );
  await sidebar(page);
  await page.getByRole("button", { name: "Add project", exact: true }).click();
  await expect(path).toBeVisible();
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Switch project", exact: true })
    .click();
  await page.getByRole("option", { name: "Add project…", exact: true }).click();
  await expect(path).toBeVisible();
});

test("palette search actions, threads, projects, settings and conditional install", async ({
  page,
}) => {
  await press(page, "Mod+k");
  const search = page.getByRole("combobox", {
    name: "Search commands, threads, and projects",
  });
  await search.fill("Install Alex");
  await expect(
    page.getByRole("option", { name: "Install Alex", exact: true }),
  ).toBeHidden();
  await search.fill("Polish the settings panel");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/t\/5/);
  await press(page, "Mod+k");
  await search.fill("Switch to alex");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toContainText("alex");
  await press(page, "Mod+k");
  await search.fill("Add project");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("combobox", { name: "Folder path" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await press(page, "Mod+/");
  await expect(
    page.getByRole("dialog", { name: "Settings & shortcuts" }),
  ).toBeVisible();
  await expect(
    page.getByText("Simulated responses", { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    const event = new Event("beforeinstallprompt", { cancelable: true });
    Object.defineProperty(event, "prompt", { value: () => Promise.resolve() });
    window.dispatchEvent(event);
  });
  await press(page, "Mod+k");
  await search.fill("Install Alex");
  await page.getByRole("option", { name: "Install Alex", exact: true }).click();
  await expect(search).toBeHidden();
});

test("theme follows system until overridden, only theme persists, d guards and modal pause", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveClass("dark");
  const composer = page.getByRole("textbox", { name: "Message Alex" });
  await composer.fill("d");
  await composer.press("d");
  await expect(page.locator("html")).toHaveClass("dark");
  await composer.blur();
  await page.keyboard.press("d");
  await expect(page.locator("html")).not.toHaveClass("dark");
  await page.emulateMedia({ colorScheme: "light" });
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).not.toHaveClass("dark");
  await press(page, "Mod+k");
  const search = page.getByRole("combobox", {
    name: "Search commands, threads, and projects",
  });
  await press(page, "Mod+Shift+n");
  await expect(search).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "Folder path" }),
  ).toBeHidden();
  await press(page, "Mod+b");
  await expect(search).toBeVisible();
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.locator("html")).not.toHaveClass("dark");
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([
    "alex-theme",
  ]);
  expect(await page.context().cookies()).toEqual([]);
  await expect(composer).toHaveValue("");
});

test("mobile drawer focus trap, dismissal, resize, and no overflow", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  if ((page.viewportSize()?.width ?? 1440) < 768) {
    await expect(
      page.getByRole("textbox", { name: "Search threads", exact: true }),
    ).toBeHidden();
    await sidebar(page);
    const dialog = page.getByRole("dialog", { name: "Sidebar", exact: true });
    await expect(dialog).toBeVisible();
    for (let index = 0; index < 16; index++) {
      await page.keyboard.press("Tab");
      await expect
        .poll(() =>
          dialog.evaluate((element) =>
            element.contains(document.activeElement),
          ),
        )
        .toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await sidebar(page);
    await page.getByRole("button", { name: "Close sidebar" }).click();
    await expect(dialog).toBeHidden();
    await sidebar(page);
    await page.mouse.click((page.viewportSize()?.width ?? 390) - 2, 450);
    await expect(dialog).toBeHidden();
    await sidebar(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(dialog).toBeHidden();
    await page.setViewportSize({ width: 320, height: 900 });
    await expect(
      page.getByRole("textbox", { name: "Search threads", exact: true }),
    ).toBeHidden();
  }
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await expect(page.getByRole("button", { name: "Right sidebar" })).toHaveCount(
    0,
  );
  expect(errors).toEqual([]);
});

test("touch hides every key hint and footer", async ({ browser, baseURL }) => {
  const context = await browser.newContext({
    hasTouch: true,
    viewport: { width: 390, height: 900 },
  });
  const page = await context.newPage();
  await page.goto(baseURL + "/?latency=0");
  await press(page, "Mod+k");
  await expect(page.locator("[data-key-hints]")).toBeHidden();
  const hints = page.locator('[data-slot="kbd"]');
  for (let index = 0; index < (await hints.count()); index++)
    await expect(hints.nth(index)).toBeHidden();
  await context.close();
});
