import { expect, test } from "@playwright/test";

test.beforeEach(async ({page})=>{
  await page.route("**/api/market/pulse",route=>route.fulfill({json:{stories:[],calendar:null,index:null}}));
  await page.route("**/api/market/calendar",route=>route.fulfill({json:{events:[],start:"2026-12-21",end:"2026-12-27"}}));
  await page.route("**/api/market/prices",route=>route.fulfill({json:{checkedAt:Date.now(),
    instruments:[{symbol:"SPY",name:"S&P 500 ETF",value:546.82,change:1.2,asOf:new Date().toISOString()}]}}));
  const empty = {lines:[]};
  await page.route("**/api/market/summary",route=>route.fulfill({json:{
    macro:empty,credit:empty,positioning:empty,volatility:empty,breadth:empty,
  }}));
});

test("keeps the snapshot on one laptop screen and reflows on phones", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 768 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "MarketPulse" })).toBeVisible();
  await expect(page.getByRole("button",{name:"Sign out"})).toHaveCount(0);
  await expect(page.getByRole("row", { name: /SPY.*546.82/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Fear & Greed/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Market drivers/ })).toBeVisible();
  await expect(page.getByRole("heading",{name:/Market benchmarks/})).toBeVisible();
  await expect(page.getByLabel("Intraday credit stress")).toContainText("Waiting for matched trades");
  await expect(page.getByLabel("Leadership gap")).toContainText("Waiting for current trades");
  await expect(page.getByRole("link",{name:/ICE settlements/})).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(768);
  for (const width of [320, 768, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});

test("retired private and write routes are unavailable",async({request})=>{
  for(const path of ["/sign-in","/api/watchlists","/api/alerts","/api/admin/refresh","/api/market/quotes"]){
    expect((await request.get(path)).status()).toBe(404);
  }
  expect((await request.post("/api/market/summary")).status()).toBe(405);
});

test("polls only while visible and catches up when stale", async ({ page }) => {
  await page.clock.install();
  const counts = { summary: 0, pulse: 0, prices: 0, calendar: 0 };
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path === "/api/market/summary") counts.summary++;
    if (path === "/api/market/prices") counts.prices++;
    if (path === "/api/market/calendar") counts.calendar++;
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
  await page.clock.fastForward(16_000);
  await expect.poll(() => counts).toEqual({...initial, prices: initial.prices+1});
  await expect(ready).toBeEnabled();
  await page.clock.fastForward(106_000);
  const second = { ...initial, prices: initial.prices+2, pulse: initial.pulse+1 };
  await expect.poll(() => counts).toEqual(second);
  await expect(ready).toBeEnabled();
  await visibility("hidden");
  await page.clock.fastForward(900_000);
  expect(counts).toEqual(second);
  await visibility("visible");
  await expect.poll(() => counts).toEqual({summary:second.summary+1,pulse:second.pulse+1,prices:second.prices+1,calendar:second.calendar+1});
});

test("calendar checks pending actuals every 30 seconds without refreshing daily data",async({page})=>{
  const start = Date.parse("2026-12-23T13:30:02Z");
  await page.clock.install({time:new Date(start)});
  let calls = 0;
  let summaries = 0;
  page.on("request",request=>{if(request.url().endsWith("/summary")) summaries++;});
  await page.route("**/api/market/calendar",route=>{
    calls++;
    return route.fulfill({json:{start:"2026-12-21",end:"2026-12-27",events:[
      {title:"GDP",date:"2026-12-23",releaseAt:start-2000,actual:calls === 1 ? null : "4.1%"}
    ]}});
  });
  await page.goto("/");
  await expect(page.getByText("Pending",{exact:true})).toBeVisible();
  const initial = summaries;
  await page.clock.fastForward(31000);
  await expect(page.getByText("4.1%",{exact:true})).toBeVisible();
  await page.clock.fastForward(31000);
  expect(calls).toBe(2);
  expect(summaries).toBe(initial);
});

test("explains data cells and keyboard selections without leaving the snapshot", async ({page}) => {
  await page.route("**/api/market/calendar", route => route.fulfill({json:{
    start:"2026-12-21", end:"2026-12-27",
    events:[{date:"2026-12-22", title:"CPI m/m", url:"https://www.bls.gov/cpi/"}],
  }}));
  await page.goto("/");
  const dialog = page.getByRole("dialog");
  await page.getByText("546.82").click();
  await expect(dialog).toContainText("+1.20% vs close");
  await expect(dialog).toContainText("Larger companies");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", {name:/SPY S&P 500 ETF/})).toBeFocused();
  await page.getByRole("button", {name:"High yield",exact:true}).press("Enter");
  await expect(dialog).toContainText("3.7 percentage points");
  await dialog.getByText("Close").click();
  await page.getByText("CPI m/m").click();
  await expect(dialog).toContainText("consumer prices");
  await expect(dialog.getByRole("link")).toHaveAttribute("href","https://www.bls.gov/cpi/");
});

test.describe("Phone dashboard", () => {
  test.use({isMobile:true,hasTouch:true,viewport:{width:390,height:844}});

  test("jumps to quotes and opens explanations by touch", async ({page}) => {
    await page.goto("/");
    const quote = page.getByRole("row", {name:/SPY.*546.82/});
    await expect(quote).toBeVisible();
    for (const [width,height] of [[320,568],[375,667],[430,932],[844,390],[390,844]]) {
      await page.setViewportSize({width,height});
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      expect((await quote.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
    await page.getByRole("link",{name:"Markets"}).tap();
    await expect(quote).toBeInViewport();
    await quote.getByText("546.82").tap();
    await expect(page.getByRole("dialog")).toBeInViewport();
    await page.getByRole("button",{name:"Close",exact:true}).tap();
    await page.getByRole("link",{name:"Overview"}).tap();
    await expect(page.getByRole("heading",{name:"MarketPulse"})).toBeInViewport();
  });
});
