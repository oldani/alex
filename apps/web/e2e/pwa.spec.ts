import { test, expect } from "@playwright/test";

test.use({ baseURL: "http://127.0.0.1:4173" });

test("production manifest, controlling service worker, and offline app shell", async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  const apiRequests: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api"))
      apiRequests.push(request.url());
  });
  await page.goto("/?latency=0");
  const manifestURL = await page
    .locator('link[rel="manifest"]')
    .getAttribute("href");
  expect(manifestURL).toBeTruthy();
  const manifest = await page.evaluate(async (url) => {
    if (!url) throw new Error("Missing manifest");
    const response = await fetch(url);
    const value: unknown = await response.json();
    return value;
  }, manifestURL);
  expect(manifest).toMatchObject({
    name: "Alex",
    display: "standalone",
    start_url: "/",
    icons: [{ sizes: "192x192" }, { sizes: "512x512" }],
  });
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
    )
    .toBe(true);
  await page
    .getByRole("textbox", { name: "Message Alex" })
    .fill("A session-only conversation");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page).toHaveURL(/\/t\//);
  await context.setOffline(true);
  await page.goto("/?latency=0");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "What should we build",
  );
  await expect(page.getByRole("textbox", { name: "Message Alex" })).toHaveValue(
    "",
  );
  await expect(
    page.getByText("A session-only conversation", { exact: true }),
  ).toHaveCount(0);
  expect(apiRequests).toEqual([]);
  expect(errors).toEqual([]);
});
