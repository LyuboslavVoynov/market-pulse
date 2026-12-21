import { expect, test } from "vitest";
import { liquidityReading, volatilityReading } from "../lib/dashboard/conditions";

const pair = (a:number,b:number) => [{date:"2026-12-09",value:a},{date:"2026-12-16",value:b}];
const today = "2026-12-18";
const base = {WALCL:pair(6000000,6050000),WTREGEN:pair(500000,510000),RRPONTSYD:pair(100,110)};

test("liquidity accounts for both source units and weekly direction", () => {
  expect(liquidityReading(base,today)).toMatchObject({tone:"Bullish",value:"+$30.0bn (+0.56%)",comparison:"$5,400.0bn → $5,430.0bn"});
  expect(liquidityReading({...base,WALCL:pair(6000000,6010000)},today).tone).toBe("Neutral");
  expect(liquidityReading({...base,WALCL:pair(6000000,5950000)},today).tone).toBe("Bearish");
  expect(liquidityReading({...base,WTREGEN:[]},today).tone).toBe("Unavailable");
  expect(liquidityReading(base,"2027-01-10").tone).toBe("Unavailable");
});

test.each([[18,"Bullish"],[19,"Neutral"],[21,"Neutral"],[22,"Bearish"],[0,"Unavailable"]] as const)("compares VIX %s against 20", (vix,tone) => {
  expect(volatilityReading({VIXCLS:pair(22,vix),VXVCLS:pair(21,20)},today).tone).toBe(tone);
});
test("does not compare unmatched or stale volatility closes", () => {
  expect(volatilityReading({VIXCLS:pair(19,20),VXVCLS:pair(20,22).slice(0,1)},today).tone).toBe("Unavailable");
});
