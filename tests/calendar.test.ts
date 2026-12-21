import { expect, test, vi } from "vitest";
import { decisionDates, weeklyCalendar, weeklyEvents, weekOf } from "../lib/dashboard/calendar";

vi.mock("../lib/providers/fred", () => ({
  getEconomicCalendar: async () => ({data:[],state:"unavailable"}),
}));

test("Monday to Sunday includes a year boundary", () => {
  expect(weekOf("2027-01-03")).toEqual({start:"2026-12-28",end:"2027-01-03"});
});
test("filters daily Fed entries and ranks before sorting by date", () => {
  const data = ["Gross Domestic Product","Employment Situation","Consumer Price Index","FOMC Press Release"]
    .map((name,i) => ({name,date:"2026-12-"+(21+i),sourceUrl:"fred"}));
  expect(weeklyEvents("2026-12-21",data,["2026-12-24","2026-12-30"]).map(e=>e.title))
    .toEqual(["Payrolls & unemployment","CPI inflation","Fed rate decision"]);
});
test("reads final meeting day from Fed calendar", () => {
  const html = '2026 FOMC Meetings<div class="fomc-meeting__month"><strong>January</strong></div><div class="fomc-meeting__date">27-28*</div>';
  expect(decisionDates(html,"2026")).toEqual(["2026-01-28"]);
});
test("failed feeds are distinct from a quiet week", async () => {
  vi.stubGlobal("fetch",vi.fn().mockRejectedValue(new Error("offline")));
  try {
    expect(await weeklyCalendar("2026-12-21")).toMatchObject({events:[],missing:"FRED + Fed"});
  } finally { vi.unstubAllGlobals(); }
});
