import { liquidityReading, volatilityReading } from "./conditions";
import { marketRegime } from "./regime";
import { divergences } from "./divergences";
import { subDays } from "date-fns";
import { relativeStrength } from "@/lib/analytics/series";
import type { Access } from "@/lib/db/auth";
import { getCftcPositioning } from "@/lib/intelligence";
import { fredBasisPointScale, getMarketHistory } from "@/lib/providers/market";
import { demoDashboard } from "./demo";
import { type ChartLine, type MarketSummaryData, type SummaryTrend } from "./model";
import { demoEnabled, marketMacroSeries, marketQuotes, quoteMetric } from "./server";
import { sectorSymbols, watchlist } from "./navigation";

const instruments = [...watchlist, ...sectorSymbols, "DIA", "GLD", "USO", "UUP", "EFA"];

const fredSeries = [
  ["BAMLH0A0HYM2", "High yield", "blue", true], ["BAMLC0A0CM", "Investment grade", "teal", true],
  ["VIXCLS", "VIX", "blue", false], ["VXVCLS", "VIX3M", "teal", false],
  ["DGS10", "US 10-year yield", "teal", false],
  ["DGS2", "2-year yield", "blue", false], ["DGS5", "5-year yield", "blue", false],
  ["DGS30", "30-year yield", "blue", false], ["SOFR", "SOFR", "blue", false],
  ["DFF", "Fed funds", "blue", false],
  ["WALCL","Fed assets","blue",false], ["WTREGEN","Treasury cash","blue",false],
  ["RRPONTSYD","Reverse repo","blue",false],
] as const;
const positioningGroups = [["Asset manager", "Asset managers", "blue"], ["Leveraged money", "Leveraged funds", "teal"]] as const;
const day = (date: Date) => date.toISOString().slice(0, 10);

// Reuse only successful provider reads, never the authenticated database fallback.
type PublicRead = Awaited<ReturnType<typeof marketMacroSeries>>;
const recent = new Map<string,{start:string;expires:number;result:PublicRead}>();
async function summarySeries(code:string, access:Access, start:string) {
  const cached = recent.get(code);
  if (cached?.start === start && cached.expires > Date.now()) return cached.result;
  const result = await marketMacroSeries(code, access, {start});
  if (result.state === "ok" && result.data.length) {
    const weekly = ["WALCL","WTREGEN","RRPONTSYD"].includes(code);
    recent.set(code,{start,expires:Date.now() + (weekly ? 900_000 : 60_000),result});
  }
  return result;
}

async function summaryFred(access: Access, start: string) {
  return Promise.all(fredSeries.map(async ([code, name, color, spread]) => {
    const result = await summarySeries(code, access, start);
    const scale = spread ? fredBasisPointScale(result.storedUnits ?? result.series?.units) : 1;
    const points = scale === null ? [] : result.data.map(({ date, value }) => ({ date, value: value * scale }));
    return { code, line: { name, color, points }, message: result.message };
  }));
}

async function summaryPositioning(start: string): Promise<SummaryTrend> {
  const result = await getCftcPositioning();
  return {
    source: "CFTC weekly report", note: result.failures?.financial,
    lines: positioningGroups.map(([category, name, color]) => ({
      name, color, points: result.data.filter(row => row.code === "13874A" && row.category === category && row.observationDate >= start)
        .map(row => ({ date: row.observationDate, value: row.netPercent })).reverse(),
    })),
  };
}

async function summaryBreadth(start: string) {
  const symbols = ["RSP", "SPY", "IWM", "XLP", "XLU", "XLV"];
  const results = await Promise.all(symbols.map(symbol => getMarketHistory(symbol, { start })));
  const [equal, cap] = results;
  const closes = Object.fromEntries(results.map(({data},i) => [symbols[i],
    data.filter(row => row.provider === cap.data[0]?.provider).map(row => ({date:row.date, value:row.close}))]));
  const source = equal.data[0]?.provider;
  const aligned = source && source === cap.data[0]?.provider;
  const adjusted = [equal, cap].every(result => result.data.every(row => row.adjustedClose !== null));
  const prices = (history: typeof equal.data) => history.map(row => ({ date: row.date, value: adjusted ? row.adjustedClose! : row.close }));
  const ratio = aligned ? relativeStrength(prices(equal.data), prices(cap.data)) : [];
  const base = ratio[0]?.value;
  return { closes, breadth: {
    source: aligned ? `${source} · ${adjusted ? "adjusted" : "raw"} closes` : "Daily ETF prices",
    lines: base ? [{ name: "RSP / SPY", color: "blue", points: ratio.map(point => ({ ...point, value: 100 * point.value / base })) }] : [],
  }};
}

function demoSummary(days: number): MarketSummaryData {
  const sample = demoDashboard(instruments, days);
  const source = "Illustrative data";
  const trend = (lines: ChartLine[]): SummaryTrend => ({ source, lines });
  const chart = (name: string, color: string, values: number[], interval: number): ChartLine => ({
    name, color, points: values.map((value, index) => ({
      date: day(subDays(new Date("2026-12-17T00:00:00Z"), interval * (values.length - index - 1))), value,
    })).filter(point => point.date >= day(subDays(new Date("2026-12-17T00:00:00Z"), days))),
  });
  return {
    liquidity: {tone:"Neutral",date:"2026-12-16",value:"+$6.2bn this week",meaning:"Cash availability little changed"},
    volatilitySignal: volatilityReading({VIXCLS:sample.charts.volatility[0].points,VXVCLS:[{date:"2026-12-17",value:21.4}]},"2026-12-18"),
    regime: marketRegime({
      SPY: chart("SPY","blue",[100,101,102,101,100,101],1).points,
      RSP: chart("RSP","blue",[100,101,102,101,100,100.76],1).points,
      HY: sample.charts.credit[0].points, VIX: sample.charts.volatility[0].points,
    }, "2026-12-18"),
    checks: divergences({
      SPY: chart("SPY","blue",[100,101],1).points,
      RSP: chart("RSP","blue",[100,100.76],1).points,
      IWM: chart("IWM","blue",[100,99],1).points,
      HY: sample.charts.credit[0].points, VIX: sample.charts.volatility[0].points,
    }, "2026-12-18"),
    instruments: sample.quotes,
    credit: trend(sample.charts.credit), volatility: trend(sample.charts.volatility), macro: trend(sample.charts.macro),
    positioning: trend([chart("Asset managers", "blue", [31.4, 32.1, 33.2, 33.64], 7), chart("Leveraged funds", "teal", [-10.2, -9.3, -7.2, -6.66], 7)]),
    breadth: trend([chart("RSP / SPY", "blue", [100, 100.12, 99.95, 99.76, 99.84, 99.6], 1)]),
  };
}

export async function getMarketSummary(access: Access, days: number): Promise<MarketSummaryData> {
  if (demoEnabled()) return demoSummary(days);
  const start = day(subDays(new Date(), days));
  const [fred, positioning, {breadth, closes}, quotes] = await Promise.all([
    summaryFred(access, start), summaryPositioning(start), summaryBreadth(start),
    marketQuotes(instruments, access),
  ]);
  const trend = (first: number, end: number): SummaryTrend => {
    const series = fred.slice(first, end);
    return { source: "FRED", lines: series.map(item => item.line), note: series.map(item => item.message).find(Boolean) };
  };
  const bySymbol = new Map(quotes.data.map(quote => [quote.symbol, quote]));
  const today = new Intl.DateTimeFormat("sv-SE", {timeZone:"America/New_York"}).format(new Date());
  const checks = divergences({ ...closes, HY: fred[0].line.points, VIX: fred[2].line.points, US10Y: fred[4].line.points }, today);
  const regime = marketRegime({ ...closes, HY: fred[0].line.points, VIX: fred[2].line.points }, today);
  const series = Object.fromEntries(fred.map(({code,line}) => [code,line.points]));
  return { liquidity:liquidityReading(series,today), volatilitySignal:volatilityReading(series,today), regime, checks, instruments: instruments.map(symbol => quoteMetric(symbol, bySymbol.get(symbol))),
    credit: trend(0, 2), volatility: trend(2, 4), macro: trend(4, fred.findIndex(item => item.code === "WALCL")), positioning, breadth };
}
