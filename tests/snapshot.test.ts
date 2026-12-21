import { afterEach, expect, test, vi } from "vitest";
import { snapshotEndpoint } from "../lib/dashboard/endpoint";
import { parseCftcRows } from "../lib/intelligence/cftc";

afterEach(() => { vi.useRealTimers(); });

test("concurrent requests share a single read and the cache expires on demand", async () => {
  vi.useFakeTimers({toFake:["Date"]});
  const load = vi.fn(async () => ({quotes:24}));
  const get = snapshotEndpoint(load);
  const [a,b] = await Promise.all([get(),get()]);
  expect(await a.json()).toEqual(await b.json());
  expect(a.headers.get("Vercel-CDN-Cache-Control")).toContain("s-maxage=60");
  await get();
  expect(load).toHaveBeenCalledTimes(1);
  vi.setSystemTime(Date.now()+61000);
  expect(load).toHaveBeenCalledTimes(1);
  await get();
  expect(load).toHaveBeenCalledTimes(2);
});

test("failed snapshots hide internal errors and allow a retry", async () => {
  const load = vi.fn(async () => ({ok:true})).mockRejectedValueOnce(new Error("private upstream error"));
  const get = snapshotEndpoint(load);
  const response = await get();
  expect(response.status).toBe(503);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.text()).not.toContain("private");
  expect((await get()).status).toBe(200);
});

test("S&P futures positions exclude other contracts, duplicates and invalid counts", () => {
  const row = {cftc_contract_market_code:"13874A",report_date_as_yyyy_mm_dd:"2026-12-15T00:00:00",
    open_interest_all:"1000",asset_mgr_positions_long:"500",asset_mgr_positions_short:"200",
    lev_money_positions_long:"150",lev_money_positions_short:"300"};
  expect(parseCftcRows([row,row,{...row,cftc_contract_market_code:"123"},{...row,open_interest_all:"0"}]))
    .toEqual([{category:"Asset manager",observationDate:"2026-12-15",netPercent:30},
      {category:"Leveraged money",observationDate:"2026-12-15",netPercent:-15}]);
});
