import { expect, test } from "vitest";
import { investorBrief, smartMoney } from "../lib/dashboard/brief";
import { marketRegime } from "../lib/dashboard/regime";

const series = (last:number) => [10,11,14,15,16,17].map((d,i) =>
  ({date:"2026-12-"+d,value:i===5?last:100}));

test("highlights narrowing spreads and a confirming stock rally", () => {
  const regime = marketRegime({SPY:series(102),RSP:series(100.15),HY:series(92),VIX:series(98)},"2026-12-18")!;
  const brief = investorBrief(regime);
  expect(brief.market).toBe("1.00 → 0.92 percentage points");
  expect(brief.tone).toBe("Bullish");
  expect(brief.watchTone).toBe("Bullish");
});

test("flags opposing credit and equity moves and omits missing volatility", () => {
  const regime = marketRegime({SPY:series(102),RSP:series(102),HY:series(110)},"2026-12-18")!;
  expect(investorBrief(regime).watchTone).toBe("Bearish");
  expect(investorBrief(regime).watch).not.toContain("swings");
});

test("smaller positive position remains bullish and motive is qualified", () => {
  const data = {source:"CFTC",lines:[{name:"Asset managers",color:"blue",points:[
    {date:"2026-12-08",value:35.7},{date:"2026-12-15",value:33.64}]}]};
  expect(smartMoney(data)).toMatchObject({tone:"Neutral",headline:"Less bullish",move:"+35.70% → +33.64%"});
  expect(smartMoney(data).detail).toContain("Possible");
  expect(smartMoney({source:"CFTC",lines:[]}).headline).toContain("unavailable");
});

test("quiet credit is amber, missing credit is unscored", () => {
  const inputs = {SPY:series(101),RSP:series(101),VIX:series(98)};
  expect(investorBrief(marketRegime(inputs,"2026-12-18")).tone).toBe("Unavailable");
  expect(investorBrief(marketRegime({...inputs,HY:series(104)},"2026-12-18")).tone).toBe("Neutral");
});
