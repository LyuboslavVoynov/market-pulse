import { liquidityReading, volatilityReading } from "./conditions";
import { marketRegime } from "./regime";
import { divergences } from "./divergences";
import { subDays } from "date-fns";
import { relativeStrength } from "@/lib/analytics/series";
import { getCftcPositioning } from "@/lib/intelligence/cftc";
import { fredBasisPointScale, getMacroSeries } from "@/lib/providers/fred";
import { getMarketHistory } from "@/lib/providers/history";
import { getAlpacaQuotes } from "@/lib/providers/alpaca";
import type { Quote } from "@/lib/providers/types";
import { type Metric, type MarketSummaryData, type SummaryTrend } from "./model";
import { instrumentNames, sectorSymbols, benchmarkSymbols } from "./navigation";

const instruments = [...benchmarkSymbols, ...sectorSymbols, "DIA", "GLD", "USO", "UUP", "EFA"];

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

// Reuse successful reads across dashboard refreshes.
type PublicRead = Awaited<ReturnType<typeof getMacroSeries>>;
const recent = new Map<string,{start:string;expires:number;result:PublicRead}>();
async function summarySeries(code:string, start:string) {
  const cached = recent.get(code);
  if (cached?.start === start && cached.expires > Date.now()) return cached.result;
  const result = await getMacroSeries(code, {start});
  if (result.state === "ok" && result.data.length) {
    const weekly = ["WALCL","WTREGEN","RRPONTSYD"].includes(code);
    recent.set(code,{start,expires:Date.now() + (weekly ? 900_000 : 60_000),result});
  }
  return result;
}

async function summaryFred(start: string) {
  return Promise.all(fredSeries.map(async ([code, name, color, spread]) => {
    const result = await summarySeries(code, start);
    const scale = spread ? fredBasisPointScale(result.series?.units) : 1;
    const points = scale === null ? [] : result.data.map(({ date, value }) => ({ date, value: value * scale }));
    return { code, line: { name, color, points }, message: result.message };
  }));
}

async function summaryPositioning(start: string): Promise<SummaryTrend> {
  const result = await getCftcPositioning();
  return {
    source: "CFTC weekly report", note: result.message,
    lines: positioningGroups.map(([category, name, color]) => ({
      name, color, points: result.data.filter(row => row.category === category && row.observationDate >= start)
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
  const ratio = aligned ? relativeStrength(closes.RSP,closes.SPY) : [];
  const base = ratio[0]?.value;
  return { closes, breadth: {
    source: aligned ? `${source} · raw closes` : "Daily ETF prices",
    lines: base ? [{ name: "RSP / SPY", color: "blue", points: ratio.map(point => ({ ...point, value: 100 * point.value / base })) }] : [],
  }};
}


function quoteMetric(symbol:string,quote?:Quote):Metric {
  return {symbol,name:instrumentNames[symbol] ?? symbol,value:quote?.price ?? null,
    change:quote?.changePercent ?? null, freshness:quote?.freshness.toLowerCase() ?? "Unavailable",
    provider:quote?.provider, asOf:quote?.observedAt, refreshedAt:quote?.retrievedAt};
}
export async function getMarketSummary():Promise<MarketSummaryData> {
  const days = 31;
  const start = day(subDays(new Date(), days));
  const [fred, positioning, {breadth, closes}, quotes] = await Promise.all([
    summaryFred(start), summaryPositioning(start), summaryBreadth(start),
    getAlpacaQuotes(instruments),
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
