import { expect, test } from "vitest";
import { divergences } from "../lib/dashboard/divergences";

const pair = (value: number) => [{ date:"2026-12-16", value:100 }, { date:"2026-12-17", value }];
const today = "2026-12-18";
test("matches rising stocks against credit, breadth, volatility and defensives", () => {
  const result = divergences({ SPY:pair(101), HY:pair(102), RSP:pair(99), VIX:pair(101),
    US10Y:pair(99), XLP:pair(103), XLU:pair(102), XLV:pair(101) },today);
  expect(result.map(c => c.label)).toEqual(["Spreads widen","Narrow rally","VIX rising with stocks","Unavailable","Defensive rotation"]);
});
test("identifies confirmation and broader leadership", () => {
  const result = divergences({SPY:pair(101), HY:pair(99), IWM:pair(102), RSP:pair(103)},today);
  expect(result.filter(c => c.tone === "up").map(c => c.name)).toEqual(["Credit","Small caps"]);
});
test("rejects stale, incomplete and unmatched observations", () => {
  const data = { SPY:pair(101), HY:pair(99).slice(1), RSP:pair(98).slice(0,1), VIX:pair(102) };
  expect(divergences(data,today).slice(0,2).every(c => !c.date)).toBe(true);
  expect(divergences(data,"2026-12-22").every(c => !c.date)).toBe(true);
  expect(divergences(data,"2026-12-17").every(c => !c.date)).toBe(true);
});
