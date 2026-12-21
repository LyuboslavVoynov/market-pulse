import { test, expect } from "vitest";
import { marketRegime } from "../lib/dashboard/regime";

const series = (last: number) => ["10","11","14","15","16","17"].map((d,i) =>
  ({ date:"2026-12-"+d, value:i === 5 ? last : 100 }));
const today = "2026-12-18";
const inputs = { SPY:series(101), RSP:series(102), HY:series(95), VIX:series(99) };

test("risk appetite increases with broader gains, tighter credit and lower volatility", () => {
  expect(marketRegime(inputs,today)).toMatchObject({label:"Risk On",score:4});
});
test("mixed votes, quiet markets and risk off", () => {
  expect(marketRegime({...inputs,HY:series(105), VIX:series(101)},today)?.label).toBe("Neutral");
  expect(marketRegime({SPY:series(100.1),HY:series(101),VIX:series(100)},today)?.score).toBe(0);
  expect(marketRegime({SPY:series(99),HY:series(105),VIX:series(100)},today)).toMatchObject({label:"Risk Off",score:-2});
});
test("requires recent matching sessions and at least three inputs", () => {
  expect(marketRegime(inputs,"2026-12-22")).toBeNull();
  expect(marketRegime({...inputs,HY:[],VIX:series(99).slice(1)},today)).toBeNull();
  expect(marketRegime({...inputs,SPY:[]},today)).toBeNull();
});
