import { getMacroSeries } from "../providers/fred";

const measures = {
  "CPI inflation": ["CPIAUCSL","CPI m/m","CPI m/m"],
  "Payrolls & unemployment": ["PAYEMS","Non-Farm Employment Change","Nonfarm payrolls"],
  "PCE inflation": ["PCEPILFE","Core PCE Price Index m/m","Core PCE m/m"],
  GDP: ["A191RL1Q225SBEA","GDP q/q","GDP q/q ann."],
  "Retail sales": ["RSAFS","Retail Sales m/m","Retail sales m/m"],
  "PPI inflation": ["PPIFIS","PPI m/m","PPI m/m"],
  "Job openings": ["JTSJOL","JOLTS Job Openings","Job openings"],
  "Jobless claims": ["ICSA","Unemployment Claims","Initial claims"],
  "Fed rate decision": ["DFEDTARU","Federal Funds Rate","Fed upper rate"],
} as const;

type Entry = {country:string; title:string; date:string; forecast:string; previous:string};
const eastern = new Intl.DateTimeFormat("sv-SE",{timeZone:"America/New_York"});
export const forecastUrl = "https://nfs.faireconomy.media/ff_calendar_thisweek.json";

export async function forecasts(): Promise<Entry[]> {
  const response = await fetch(forecastUrl,{signal:AbortSignal.timeout(4000),next:{revalidate:1800}});
  if (!response.ok) return [];
  const rows = await response.json();
  return Array.isArray(rows) ? rows.filter(r => r?.country === "USD" && typeof r.title === "string" && Number.isFinite(Date.parse(r.date))) : [];
}

export function reported(code:string, data:{date:string;value:number}[], updated:string, date:string) {
  const current = data.at(-1), prior = data.at(-2);
  if (!current || !Number.isFinite(current.value)) return null;
  const value = current.value;
  const age = (Date.parse(date)-Date.parse(current.date))/86400000;
  // Target range changes normally take effect the following day.
  if (code === "DFEDTARU") return age === -1 ? value.toFixed(2)+"%" : null;
  if (updated.slice(0,10) !== date || age < 0) return null;
  if (code === "ICSA") return age <= 7 ? Math.round(value/1000)+"K" : null;
  if (code === "A191RL1Q225SBEA") return age >= 90 && age <= 190 ? value.toFixed(1)+"%" : null;
  if (age > 85) return null;
  if (code === "JTSJOL") return (value/1000).toFixed(2)+"M";
  if (!prior || !prior.value || !Number.isFinite(prior.value)) return null;
  const gap = (Date.parse(current.date)-Date.parse(prior.date))/86400000;
  if (gap < 28 || gap > 31) return null;
  if (code === "PAYEMS") return Math.round(value-prior.value)+"K";
  return ((value/prior.value-1)*100).toFixed(1)+"%";
}

const published = new Map<string,{date:string;actual:string}>();

export async function figures(event:{title:string;date:string}, today:string, rows:Entry[]) {
  const [code,match,label] = measures[event.title as keyof typeof measures];
  const row = rows.find(r => r.country === "USD" && eastern.format(Date.parse(r.date)) === event.date &&
    (code === "A191RL1Q225SBEA" ? /^(Advance|Prelim|Final) GDP q\/q$/.test(r.title) : r.title === match));
  const valid = (v?:string) => v && /^[+-]?\d+(?:\.\d+)?[%KM]$/.test(v) ? v : null;
  const forecast = valid(row?.forecast), previous = valid(row?.previous);
  const cached = published.get(code);
  let actual = cached?.date === event.date ? cached.actual : null;
  const rate = code === "DFEDTARU";
  const asOf = rate ? new Date(Date.parse(event.date)+86400000).toISOString().slice(0,10) : event.date;
  if (!actual && today >= asOf && (!row || Date.parse(row.date) <= Date.now())) {
    const result = await getMacroSeries(code,{asOf,limit:2});
    actual = reported(code,result.data,result.series?.lastUpdated ?? "",event.date);
    if (actual) published.set(code,{date:event.date,actual});
  }
  const title = code === "A191RL1Q225SBEA" && row ? row.title+" ann." : label;
  const releaseAt = row && /(?:Z|[+-]\d{2}:\d{2})$/i.test(row.date) ? Date.parse(row.date) : null;
  return {title,forecast,previous,actual,releaseAt,impact: equityImpact(code,actual,forecast)};
}

// A growth-oriented US equity interpretation, independent of the actual market move.
const equityRules: Record<string, [string, number]> = {
  CPIAUCSL: ["%", -1], PCEPILFE: ["%", -1], PPIFIS: ["%", -1],
  DFEDTARU: ["%", -1], ICSA: ["K", -1],
  A191RL1Q225SBEA: ["%", 1], RSAFS: ["%", 1], PAYEMS: ["K", 1], JTSJOL: ["M", 1],
};

export function equityImpact(code: string, actual: string | null, forecast: string | null) {
  const rule = equityRules[code];
  if (!rule || !actual || !forecast) return null;
  const [unit,sign] = rule;
  const parse = (text:string) => text.endsWith(unit) && /^[+-]?\d+(?:\.\d+)?[%KM]$/.test(text)
    ? Number(text.slice(0,-1)) : NaN;
  const delta = parse(actual) - parse(forecast);
  if (!Number.isFinite(delta)) return null;
  if (!delta) return {direction:"neutral",reason:"In line with forecast"};
  const direction = delta * sign > 0 ? "bullish" : "bearish";
  return {direction,reason:
    (delta > 0 ? "Above" : "Below") + " forecast · " + direction +
    " signal for US stocks under a growth and inflation rule. Market reactions can differ."};
}
