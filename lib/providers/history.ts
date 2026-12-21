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
const alpacaPageSchema = z.object({
  bars: z.record(z.string(), z.array(z.object({ t: z.iso.datetime({ offset: true }),
    o: positivePrice, h: positivePrice, l: positivePrice, c: positivePrice, v: volume }))).nullish(),
  next_page_token: z.string().nullish(),
});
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

const usDate = new Intl.DateTimeFormat("sv-SE", {timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"});

function historyWindow(query: HistoryQuery): HistoryWindow | null {
  const {start, end, limit = 252} = query;
  if ([start, end].some(value => value !== undefined && !isIsoDate(value))
    || (start && end && start > end) || !Number.isInteger(limit) || limit < 1 || limit > 5_000) return null;
  const yesterday = new Date(Date.parse(usDate.format(new Date()) + "T00:00:00Z") - 86_400_000).toISOString().slice(0, 10);
  return {start, end: end && end < yesterday ? end : yesterday, limit};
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


  if (!alpacaCredentials()) return {data:[],state:"unconfigured"};
  const request = (async ():Promise<ProviderResult<HistoricalPrice[]>> => {
    try {
      const bars = await getAlpacaHistory(symbol,window);
      const provider = "Alpaca IEX daily bars";

        const retrievedAt = new Date().toISOString();
        const byDate = new Map<string, HistoricalPrice>();
        for (const bar of bars) {
          if (bar.date > window.end || (window.start && bar.date < window.start)) continue;
          if (bar.high < Math.max(bar.open, bar.close) || bar.low > Math.min(bar.open, bar.close)) continue;
          byDate.set(bar.date, {...bar, symbol, adjustedClose: null, provider, retrievedAt});
        }
        const data = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date)).slice(-window.limit);

      return {data,state:data.length ? "ok" : "unavailable"};
    } catch (error) {
      return {data:[],state:"unavailable",message:failureMessage(error)};
    }
  })();
  pendingHistory.set(requestId,request);
  try { return await request; } finally { pendingHistory.delete(requestId); }
}
