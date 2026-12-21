import { expect, test } from "vitest";
import { calendarDelay, seriesStatus, tradeStatus } from "../lib/dashboard/freshness";

const now = Date.parse("2026-12-21T15:00:00Z");
test("status is based on the source trade rather than the refresh",()=>{
  expect(tradeStatus(new Date(now-60000).toISOString(),now)).toBe("Live");
  expect(tradeStatus(new Date(now-60001).toISOString(),now)).toBe("Delayed");
  expect(tradeStatus(new Date(now-1200001).toISOString(),now)).toBe("Stale");
  expect(tradeStatus(undefined,now)).toBe("Unavailable");
  expect(seriesStatus("2026-12-18",now)).toBe("Daily");
  expect(seriesStatus("2026-12-16",now,true)).toBe("Weekly");
  expect(seriesStatus("2026-12-09",now,true)).toBe("Stale");
});
test("check just after publication, then every 30s until reported or one hour passes",()=>{
  const event={releaseAt:now,actual:null};
  expect(calendarDelay([event],now-20000)).toBe(21000);
  expect(calendarDelay([event],now)).toBe(30000);
  expect(calendarDelay([event],now+3600000)).toBe(300000);
  expect(calendarDelay([{...event,actual:"1.2%"}],now)).toBe(300000);
  expect(calendarDelay([{...event,releaseAt:null}],now)).toBe(300000);
});
