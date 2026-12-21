import { z } from "zod";
import { alpacaCredentials } from "./alpaca";
import { createTransport, failureMessage, ProviderError } from "./transport";
import { isIsoDate, normaliseSymbol, type HistoricalPrice, type ProviderResult } from "./types";

interface HistoryQuery {
  start?: string;
  end?: string;
  limit?: number;
}

interface HistoryWindow {
  start?: string;
  end: string;
  limit: number;
}

interface Bar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
}

const finiteDecimal = z.union([
  z.number().finite(),
  z.string().regex(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i).transform(Number),
]).refine(Number.isFinite);
const positivePrice = finiteDecimal.refine(value => value > 0);
const volume = finiteDecimal.refine(value => value >= 0).nullish();
const date = z.string().refine(isIsoDate);
const barFields = {open: positivePrice, high: positivePrice, low: positivePrice, close: positivePrice, volume};
const twelveSchema = z.object({
  status: z.literal("ok"),
  meta: z.object({symbol: z.string()}),
  values: z.array(z.object({datetime: date, ...barFields})),
});
const alphaSchema = z.object({
  "Meta Data": z.object({"2. Symbol": z.string()}),
  "Time Series (Daily)": z.record(date, z.object({
    "1. open": positivePrice, "2. high": positivePrice, "3. low": positivePrice, "4. close": positivePrice, "5. volume": volume,
  })),
});
const fmpSchema = z.array(z.object({symbol: z.string(), date, ...barFields}));
const alpacaPageSchema = z.object({
  bars: z.record(z.string(), z.array(z.object({ t: z.iso.datetime({ offset: true }),
    o: positivePrice, h: positivePrice, l: positivePrice, c: positivePrice, v: volume }))).nullish(),
  next_page_token: z.string().nullish(),
});

const twelveTransport = createTransport({provider: "Twelve Data", minuteBudget: 6, dailyBudget: 750});
const alphaTransport = createTransport({provider: "Alpha Vantage", minuteBudget: 5, dailyBudget: 23});
const fmpTransport = createTransport({provider: "FMP", minuteBudget: 10, dailyBudget: 225});
const alpacaTransport = createTransport({provider: "Alpaca IEX daily bars", minuteBudget: 60});

function serviceError(payload: unknown): never {
  const providerError = z.object({
    code: z.number().optional(),
    Note: z.string().optional(),
    Information: z.string().optional(),
  }).safeParse(payload);
  if (providerError.success) {
    const {code, Note, Information} = providerError.data;
    if (code === 429 || /rate limit|requests per day|quota|credits/i.test(`${Note ?? ""} ${Information ?? ""}`)) {
      throw new ProviderError("quota", "Provider history quota reached.");
    }
    if (code === 401 || code === 403) throw new ProviderError("authorization", "Provider denied history access.");
  }
  throw new ProviderError("response", "Provider did not return valid daily prices for this symbol.");
}

function twelveBars(payload: unknown, symbol: string): Bar[] {
  const result = twelveSchema.safeParse(payload);
  if (!result.success || result.data.meta.symbol.toUpperCase() !== symbol) return serviceError(payload);
  return result.data.values.map(bar => ({
    date: bar.datetime,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    volume: bar.volume ?? null,
  }));
}

function alphaBars(payload: unknown, symbol: string): Bar[] {
  const result = alphaSchema.safeParse(payload);
  if (!result.success || result.data["Meta Data"]["2. Symbol"].toUpperCase() !== symbol) return serviceError(payload);
  return Object.entries(result.data["Time Series (Daily)"]).map(([date, bar]) => ({
    date,
    open: bar["1. open"],
    high: bar["2. high"],
    low: bar["3. low"],
    close: bar["4. close"],
    volume: bar["5. volume"] ?? null,
  }));
}

function fmpBars(payload: unknown, symbol: string): Bar[] {
  const result = fmpSchema.safeParse(payload);
  if (!result.success || result.data.some(bar => bar.symbol.toUpperCase() !== symbol)) return serviceError(payload);
  return result.data.map(bar => ({
    date: bar.date,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    volume: bar.volume ?? null,
  }));
}

async function getTwelveHistory(symbol: string, window: HistoryWindow, key: string): Promise<Bar[]> {
  const url = new URL("https://api.twelvedata.com/time_series");
  url.search = new URLSearchParams({
    symbol, interval: "1day", adjust: "none", outputsize: String(window.limit), end_date: window.end, apikey: key,
  }).toString();
  if (window.start) url.searchParams.set("start_date", window.start);
  return twelveTransport.get(url, payload => twelveBars(payload, symbol));
}

async function getAlphaHistory(symbol: string, _window: HistoryWindow, key: string): Promise<Bar[]> {
  const url = new URL("https://www.alphavantage.co/query");
  url.search = new URLSearchParams({function: "TIME_SERIES_DAILY", symbol, outputsize: "compact", apikey: key}).toString();
  return alphaTransport.get(url, payload => alphaBars(payload, symbol));
}

async function getFmpHistory(symbol: string, window: HistoryWindow, key: string): Promise<Bar[]> {
  const url = new URL("https://financialmodelingprep.com/stable/historical-price-eod/full");
  url.search = new URLSearchParams({symbol, to: window.end, apikey: key}).toString();
  if (window.start) url.searchParams.set("from", window.start);
  return fmpTransport.get(url, payload => fmpBars(payload, symbol));
}

async function getAlpacaHistory(symbol: string, window: HistoryWindow): Promise<Bar[]> {
  const headers = alpacaCredentials();
  if (!headers) throw new ProviderError("authorization", "Alpaca credentials are missing.");
  const url = new URL("https://data.alpaca.markets/v2/stocks/bars");
  url.search = new URLSearchParams({ symbols: symbol, timeframe: "1Day", feed: "iex", adjustment: "raw",
    start: window.start ?? "2016-01-01", end: `${window.end}T23:59:59Z`, limit: String(window.limit), sort: "desc" }).toString();

  const rows: Bar[] = [];
  const seen = new Set<string>();
  while (rows.length < window.limit) {
    const page = await alpacaTransport.get(url, payload => {
      const parsed = alpacaPageSchema.safeParse(payload);
      if (!parsed.success) return serviceError(payload);
      return parsed.data;
    }, headers);
    for (const bar of page.bars?.[symbol] ?? []) {
      rows.push({ date: usDate.format(new Date(bar.t)), open: bar.o, high: bar.h, low: bar.l, close: bar.c, volume: bar.v ?? null });
    }
    const token = page.next_page_token;
    if (!token) break;
    if (seen.has(token)) throw new ProviderError("response", "Alpaca repeated a daily bars page.");
    seen.add(token);
    url.searchParams.set("page_token", token);
  }
  return rows;
}

const sources = [
  {name: "Twelve Data", key: "TWELVE_DATA_API_KEY", permission: "TWELVE_DATA_DISPLAY_AUTHORIZED", get: getTwelveHistory, transport: twelveTransport},
  {name: "FMP", key: "FMP_API_KEY", permission: "FMP_DISPLAY_AUTHORIZED", get: getFmpHistory, transport: fmpTransport},
  {name: "Alpha Vantage", key: "ALPHA_VANTAGE_API_KEY", get: getAlphaHistory, transport: alphaTransport},
  {name: "Alpaca IEX daily bars", key: "ALPACA_API_KEY_ID", get: getAlpacaHistory, transport: alpacaTransport},
] as const;

const usDate = new Intl.DateTimeFormat("sv-SE", {timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"});

function historyWindow(query: HistoryQuery): HistoryWindow | null {
  const {start, end, limit = 252} = query;
  if ([start, end].some(value => value !== undefined && !isIsoDate(value))
    || (start && end && start > end) || !Number.isInteger(limit) || limit < 1 || limit > 5_000) return null;
  const yesterday = new Date(Date.parse(usDate.format(new Date()) + "T00:00:00Z") - 86_400_000).toISOString().slice(0, 10);
  return {start, end: end && end < yesterday ? end : yesterday, limit};
}

function getSourceKey(source: typeof sources[number]) {
  if (source.key === "ALPACA_API_KEY_ID" && !alpacaCredentials()) return undefined;
  if ("permission" in source && process.env[source.permission] !== "true") return undefined;
  return process.env[source.key]?.trim();
}

const pendingHistory = new Map<string, Promise<ProviderResult<HistoricalPrice[]>>>();

export async function getMarketHistory(rawSymbol: string, query: HistoryQuery = {}): Promise<ProviderResult<HistoricalPrice[]>> {
  const symbol = normaliseSymbol(rawSymbol);
  const window = historyWindow(query);
  if (!symbol || !window || (window.start && window.start > window.end)) {
    return {data: [], state: "unavailable", message: "Enter a supported symbol and a date range containing completed sessions."};
  }
  const requestId = JSON.stringify([symbol, window.start, window.end, window.limit]);
  const pending = pendingHistory.get(requestId);
  if (pending) return pending;
  const request = (async (): Promise<ProviderResult<HistoricalPrice[]>> => {
    const failures: Record<string, string> = {};
    for (const source of sources) {
      const key = getSourceKey(source);
      if (!key) continue;
      try {
        const bars = await source.get(symbol, window, key);
        const retrievedAt = new Date().toISOString();
        const byDate = new Map<string, HistoricalPrice>();
        for (const bar of bars) {
          if (bar.date > window.end || (window.start && bar.date < window.start)) continue;
          if (bar.high < Math.max(bar.open, bar.close) || bar.low > Math.min(bar.open, bar.close)) continue;
          byDate.set(bar.date, {...bar, symbol, adjustedClose: null, provider: source.name, retrievedAt});
        }
        const data = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date)).slice(-window.limit);
        if (data.length) {
          return {
            data,
            state: "ok",
            message: source.name === "Alpha Vantage"
              ? "Unadjusted daily prices. Alpha Vantage compact offers the latest 100 available sessions."
              : source.key === "ALPACA_API_KEY_ID" ? "Unadjusted daily bars from IEX trades."
                : "Daily prices are not adjusted for dividends. Check provider split handling before comparing returns.",
            ...(Object.keys(failures).length ? {failures} : {}),
          };
        }
        failures[source.name] = "No valid daily bars in the requested window.";
      } catch (error) {
        failures[source.name] = failureMessage(error);
      }
    }
    if (!Object.keys(failures).length) {
      return {data: [], state: "unconfigured", message: "Configure an authorized daily-price provider. Finnhub stock candles require premium access."};
    }
    return {data: [], state: "unavailable", failures, message: "Daily price history is unavailable for this ticker and window."};
  })();
  pendingHistory.set(requestId, request);
  try {
    return await request;
  } finally {
    pendingHistory.delete(requestId);
  }
}

export function getHistoryHealth() {
  return sources.map(source => {
    const missingMessage = source.key === "ALPACA_API_KEY_ID" ? "Set both Alpaca keys for daily IEX bars."
      : "permission" in source && process.env[source.key]?.trim()
      ? "Dashboard display authorization is not configured."
      : `${source.key} is missing.`;
    return source.transport.health(Boolean(getSourceKey(source)), missingMessage);
  });
}
