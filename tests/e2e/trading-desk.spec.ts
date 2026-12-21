import { expect, test } from "@playwright/test";

test("keeps the snapshot on one laptop screen and reflows on phones", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 768 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "MarketPulse" })).toBeVisible();
  await expect(page.getByText("Demo · sample data")).toBeVisible();
  await expect(page.getByRole("row", { name: /SPY.*546.82/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Fear & Greed/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Market drivers/ })).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(768);
  for (const width of [320, 768, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});

test("redirects old dashboard links to the snapshot", async ({ page }) => {
  await page.goto("/credit");
  await expect(page).toHaveURL("http://127.0.0.1:3017/");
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

test("polls only while visible and catches up when stale", async ({ page }) => {
  await page.clock.install();
  const counts = { summary: 0, pulse: 0 };
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path === "/api/market/summary") counts.summary++;
    if (path === "/api/market/pulse") counts.pulse++;
  });
  const visibility = (state: "hidden" | "visible") => page.evaluate(value => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);
  await page.goto("/");
  const ready = page.getByRole("button", { name: "Refresh" });
  await expect(ready).toBeEnabled();
  await expect(page.getByRole("row", { name: /SPY.*546.82/ })).toBeVisible();
  const initial = { ...counts };
  await page.clock.fastForward(301_000);
  const second = { summary: initial.summary + 1, pulse: initial.pulse + 1 };
  await expect.poll(() => counts).toEqual(second);
  await expect(ready).toBeEnabled();
  await visibility("hidden");
  await page.clock.fastForward(900_000);
  expect(counts).toEqual(second);
  await visibility("visible");
  await expect.poll(() => counts).toEqual({ summary: second.summary + 1, pulse: second.pulse + 1 });
});
