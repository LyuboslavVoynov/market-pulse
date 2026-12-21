import { figures, forecasts } from "./figures";
import { getEconomicCalendar } from "../providers/fred";
import { isIsoDate } from "../providers/types";

const fed = "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm";
const releases = [
  ["Consumer Price Index", "CPI inflation"],
  ["Employment Situation", "Payrolls & unemployment"],
  ["Personal Income and Outlays", "PCE inflation"],
  ["Gross Domestic Product", "GDP"],
  ["Advance Monthly Sales for Retail and Food Services", "Retail sales"],
  ["Producer Price Index", "PPI inflation"],
  ["Job Openings and Labor Turnover Survey", "Job openings"],
  ["Unemployment Insurance Weekly Claims Report", "Jobless claims"],
];

export function weekOf(today: string) {
  const monday = Date.parse(today) - ((new Date(today).getUTCDay()+6)%7)*86400000;
  const day = (n:number) => new Date(monday+n*86400000).toISOString().slice(0,10);
  return {start:day(0),end:day(6)};
}

export function decisionDates(html: string, year: string) {
  const section = html.split(year+" FOMC Meetings")[1]?.split(/\d{4} FOMC Meetings/)[0];
  if (!section) return [];
  const dates: string[] = [];
  for (const row of section.split("fomc-meeting__month").slice(1)) {
    const month = row.match(/<strong>([^<]+)<\/strong>/)?.[1].trim().split("/").at(-1);
    const day = row.match(/fomc-meeting__date[^>]*>\s*(?:\d{1,2}-)?(\d{1,2})\*?\s*</)?.[1];
    if (!month || !day) continue;
    const stamp = Date.parse(month+" "+day+", "+year+" UTC");
    if (Number.isFinite(stamp)) dates.push(new Date(stamp).toISOString().slice(0,10));
  }
  return dates;
}

export function weeklyEvents(today: string, data: {name:string;date:string;sourceUrl:string}[], decisions: string[]) {
  const {start,end} = weekOf(today);
  const events = data.flatMap(item => {
    const rank = releases.findIndex(([name]) => name === item.name);
    return rank < 0 ? [] : [{rank, date:item.date, title:releases[rank][1], url:item.sourceUrl}];
  });
  for (const date of decisions) events.push({rank:-1,date,title:"Fed rate decision",url:fed});
  return events.filter(e => isIsoDate(e.date) && e.date >= start && e.date <= end)
    .sort((a,b) => a.rank-b.rank).slice(0,3).sort((a,b) => a.date.localeCompare(b.date));
}

async function fedDates(start:string,end:string) {
  const response = await fetch(fed,{signal:AbortSignal.timeout(4500),next:{revalidate:3600}});
  if (!response.ok) return null;
  const html = await response.text();
  const dates = [...new Set([start.slice(0,4),end.slice(0,4)])].map(year => decisionDates(html,year));
  return dates.every(group => group.length >= 8) ? dates.flat() : null;
}

async function loadSchedule(today:string) {
  const {start,end} = weekOf(today);
  const [fred,dates,rows] = await Promise.all([
    getEconomicCalendar({start,end,limit:1000}),
    fedDates(start,end).catch(() => null), forecasts().catch(() => []),
  ]);
  const events = weeklyEvents(today,fred.data,dates ?? []);
  return {start,end,events,rows,
    missing:[fred.state !== "ok" && "FRED", !dates && "Fed"].filter(Boolean).join(" + ")};
}


// Fast release checks reuse the schedule, not the reported figures.
let schedule: { day:string; until:number; data:Awaited<ReturnType<typeof loadSchedule>> } | undefined;
export async function weeklyCalendar(today:string) {
  if (!schedule || schedule.day !== today || schedule.until <= Date.now()) {
    const data = await loadSchedule(today);
    schedule = {day:today,until:Date.now()+(data.missing || !data.rows.length ? 60_000 : 900_000),data};
  }
  const {events,rows,...week} = schedule.data;
  return {...week,events:await Promise.all(events.map(async event =>
    ({ ...event, ...await figures(event,today,rows) })))};
}
