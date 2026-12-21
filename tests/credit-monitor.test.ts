import {expect,test} from "vitest";
import type {Metric} from "../lib/dashboard/model";
import {creditMonitor} from "../lib/dashboard/credit-monitor";

const now=Date.parse("2026-12-21T15:00:00Z");
function sample(hyg:number,lqd:number,ief:number) {
  const quotes=new Map<string,Metric>();
  for (const [symbol,value] of Object.entries({HYG:hyg,LQD:lqd,IEF:ief})) {
    quotes.set(symbol,{symbol,name:symbol,value,previousClose:100,previousDate:"2026-12-18",
      change:value-100,asOf:new Date(now).toISOString(),freshness:"delayed"});
  }
  return quotes;
}
test("ratios adjust for the Treasury move rather than taking raw corporate ETF returns",()=>{
  const report=creditMonitor(sample(101,102,103),now);
  expect(report.rows[0].ratio).toBeCloseTo(101/103);
  expect(report.rows[0].change).toBe(-1.94);
  expect(report.signal).toContain("stress rising");
  expect(creditMonitor(sample(99,98,97),now).signal).toContain("stress easing");
  expect(creditMonitor(sample(100,100,100),now).tone).toBe("neutral");
  expect(creditMonitor(sample(99,102,100),now).signal).not.toContain("stress rising");
});
test("uses the older trade for freshness and never scores stale, failed or mismatched prices",()=>{
  const quotes=sample(101,102,100);
  const ief=quotes.get("IEF")!;
  expect(creditMonitor(quotes,now).status).toBe("Live");
  expect(creditMonitor(quotes,now,true).rows[0].ratio).toBeNull();
  ief.asOf=new Date(now-90000).toISOString();
  expect(creditMonitor(quotes,now).status).toBe("Delayed");
  ief.asOf=new Date(now-301000).toISOString();
  expect(creditMonitor(quotes,now).rows[0].ratio).toBeNull();
  ief.asOf=new Date(now-1201000).toISOString();
  expect(creditMonitor(quotes,now).status).toBe("Stale");
  ief.asOf=new Date(now).toISOString();
  ief.previousDate="2026-12-17";
  expect(creditMonitor(quotes,now).status).toBe("Unavailable");
  quotes.delete("IEF");
  expect(creditMonitor(quotes,now).rows.every(r=>r.change===null)).toBe(true);
});
