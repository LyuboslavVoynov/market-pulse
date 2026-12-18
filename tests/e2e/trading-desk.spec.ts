import { expect, test } from "@playwright/test";

test("moves from the labelled sample desk through the chart, screener, and settings", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Market overview" })).toBeVisible();
  await expect(page.getByText("Demo · sample data", { exact: true })).toBeVisible();

  const market = page.getByRole("region", { name: "Market snapshot" });
  await expect(market.getByText("546.82", { exact: true })).toBeVisible();
  await expect(market.getByText("Sample delayed").first()).toBeVisible();

  const chart = page.getByRole("region", { name: "US equity performance" });
  await chart.getByRole("button", { name: "Expand chart" }).click();
  await expect(chart.getByRole("button", { name: "Restore chart" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(chart.getByRole("button", { name: "Expand chart" })).toHaveAttribute("aria-pressed", "false");

  const threeMonths = page.getByRole("group", { name: "Chart date range" }).getByRole("button", { name: "3M" });
  await threeMonths.click();
  await expect(threeMonths).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("link", { name: "Credit Intelligence" }).click();
  await expect(page.getByRole("heading", { name: "Credit Intelligence" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "US corporate spreads" })).toBeVisible();

  await page.getByRole("button", { name: /Search instruments/ }).click();
  const search = page.getByRole("dialog", { name: "Find an instrument" });
  await search.getByRole("searchbox", { name: "Filter instruments" }).fill("QQQ");
  await search.getByRole("button", { name: /^QQQ/ }).click();
  await expect(page).toHaveURL(/\/screener\?symbol=QQQ$/);
  await expect(page.getByRole("heading", { name: "Market Screener" })).toBeVisible();
  await expect(page.getByRole("row", { name: /QQQ.*478\.31/ })).toBeVisible();

  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await page.getByRole("combobox", { name: "Theme" }).selectOption("light");
  await expect(page.locator("[data-theme]")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Theme" })).toHaveValue("light");
  expect(pageErrors).toEqual([]);
});

test("keeps mobile navigation usable without document overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByText("Demo · sample data", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Market snapshot" }).getByText("546.82", { exact: true })).toBeVisible();
  for (const width of [320, 768, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }

  await page.getByRole("button", { name: "Toggle sidebar" }).click();
  await page.getByRole("link", { name: "Risk Model" }).click();
  await expect(page.getByRole("heading", { name: "Risk Model" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Risk Model" })).toBeHidden();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("enforces access boundaries and keeps sign-out on the current origin", async ({ request }) => {
  const watchlist = await request.post("/api/watchlists", { data: { name: "Test", symbols: ["SPY"] } });
  expect(watchlist.status()).toBe(401);
  expect(await watchlist.json()).toMatchObject({ error: { code: "unauthenticated" } });

  const job = await request.post("/api/admin/ingest", { data: {} });
  expect(job.status()).toBe(401);
  expect(await job.json()).toMatchObject({ error: { code: "unauthorized_job" } });

  const signOut = await request.post("/auth/sign-out", {
    headers: { Origin: new URL(watchlist.url()).origin },
    maxRedirects: 0,
  });
  expect(signOut.status()).toBe(303);
  expect(signOut.headers()["location"]).toBe("/sign-in");
});
