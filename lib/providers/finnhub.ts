import { z } from "zod";
import { createTransport, failureMessage, ProviderError } from "./transport";
import { normaliseSymbol, type MarketStatus, type ProviderResult, type Quote } from "./types";

const transport = createTransport({provider: "Finnhub", minuteBudget: 30});
const apiKey = () => process.env.FINNHUB_API_KEY?.trim();
const quoteSchema = z.object({
  c: z.number().finite().positive(),
  pc: z.number().finite().positive(),
  o: z.number().finite().nullish(),
  h: z.number().finite().nullish(),
  l: z.number().finite().nullish(),
  t: z.number().int().positive(),
});
const statusSchema = z.object({
  exchange: z.literal("US"),
  holiday: z.string().nullable(),
  isOpen: z.boolean(),
  session: z.enum(["pre-market", "regular", "post-market"]).nullable(),
  timezone: z.string().min(1),
  t: z.number().int().positive(),
});

const quoteLifetime = 60_000;
const fallbackLifetime = 7 * 86_400_000;
const staleQuoteAge = 20 * 60_000;
const maxQuoteSymbols = 24;
const quoteCache = new Map<string, Quote>();
const inFlight = new Map<string, Promise<Quote>>();
let statusCache: MarketStatus | undefined;
let statusInFlight: Promise<MarketStatus> | undefined;

interface QuoteResult extends ProviderResult<Quote[]> {
  authorizationDeniedSymbols?: string[];
}

function positiveOrNull(value: number | null | undefined): number | null {
  return value && value > 0 ? value : null;
}

function quoteFreshness(observationTime: number, now: number): Pick<Quote, "freshness" | "freshnessNote"> {
  return now - observationTime > staleQuoteAge
    ? {freshness: "STALE", freshnessNote: "The source observation is more than 20 minutes old and may be the last available close."}
    : {freshness: "DELAYED", freshnessNote: "Periodically polled snapshot. Exchange feed delay is not independently verified."};
}

export function parseFinnhubQuote(symbol: string, raw: unknown, now = Date.now()): Quote {
  const result = quoteSchema.safeParse(raw);
  if (!result.success || result.data.t * 1000 > now + 300_000) {
    throw new ProviderError("response", "No qualifying quote returned for this instrument.");
  }
  const quote = result.data;
  const observationTime = quote.t * 1000;
  const change = quote.c - quote.pc;
  return {
    symbol,
    price: quote.c,
    previousClose: quote.pc,
    open: positiveOrNull(quote.o),
    high: positiveOrNull(quote.h),
    low: positiveOrNull(quote.l),
    change,
    changePercent: (change / quote.pc) * 100,
    observedAt: new Date(observationTime).toISOString(),
    retrievedAt: new Date(now).toISOString(),
    provider: "Finnhub",
    ...quoteFreshness(observationTime, now),
  };
}

function requestQuote(symbol: string, key: string): Promise<Quote> {
  const cached = quoteCache.get(symbol);
  const now = Date.now();
  if (cached && now - Date.parse(cached.retrievedAt) < quoteLifetime) {
    return Promise.resolve({...cached, ...quoteFreshness(Date.parse(cached.observedAt), now)});
  }
  const pending = inFlight.get(symbol);
  if (pending) return pending;
  const url = new URL("https://finnhub.io/api/v1/quote");
  url.searchParams.set("symbol", symbol);
  const request = transport.get(url, payload => parseFinnhubQuote(symbol, payload), {"X-Finnhub-Token": key})
    .then(quote => {
      if (quoteCache.size >= 240) {
        const oldest = quoteCache.keys().next();
        if (!oldest.done) quoteCache.delete(oldest.value);
      }
      quoteCache.set(symbol, quote);
      return quote;
    })
    .finally(() => inFlight.delete(symbol));
  inFlight.set(symbol, request);
  return request;
}

export async function getMarketQuotes(symbols: readonly string[]): Promise<QuoteResult> {
  const key = apiKey();
  if (!key) return {data: [], state: "unconfigured", message: "Set FINNHUB_API_KEY to retrieve market quotes."};
  const selected = Array.from(new Set(symbols.map(normaliseSymbol).filter((value): value is string => value !== null)));
  if (selected.length === 0 || selected.length > maxQuoteSymbols || symbols.some(value => !normaliseSymbol(value))) {
    return {data: [], state: "unavailable", message: `Supply 1–${maxQuoteSymbols} supported ticker symbols.`};
  }
  const data: Quote[] = [];
  const failures: Record<string, string> = {};
  const authorizationDeniedSymbols: string[] = [];
  const outcomes = await Promise.allSettled(selected.map(symbol => requestQuote(symbol, key)));
  outcomes.forEach((outcome, index) => {
    if (outcome.status === "fulfilled") {
      data.push(outcome.value);
      return;
    }
    const symbol = selected[index];
    failures[symbol] = failureMessage(outcome.reason);
    if (outcome.reason instanceof ProviderError && outcome.reason.kind === "authorization") {
      quoteCache.delete(symbol);
      authorizationDeniedSymbols.push(symbol);
      return;
    }
    const cached = quoteCache.get(symbol);
    if (cached && Date.now() - Date.parse(cached.retrievedAt) < fallbackLifetime) {
      data.push({...cached, freshness: "STALE", freshnessNote: "Refresh failed. This is the last successful snapshot."});
    }
  });
  const denied = authorizationDeniedSymbols.length ? {authorizationDeniedSymbols} : {};
  if (!data.length) return {data, failures, ...denied, state: "unavailable", message: "No requested market quotes were available."};
  const state = Object.keys(failures).length > 0 ? "partial" : "ok";
  return state === "ok" ? {data, state} : {data, state, failures, ...denied, message: "Some requested quotes could not be refreshed."};
}

function parseMarketStatus(payload: unknown): MarketStatus {
  const result = statusSchema.safeParse(payload);
  const now = Date.now();
  if (!result.success || Math.abs(now - result.data.t * 1000) > 180_000) {
    throw new ProviderError("response", "Market status response was missing, invalid, or stale.");
  }
  return {
    exchange: result.data.exchange,
    isOpen: result.data.isOpen,
    session: result.data.session,
    timezone: result.data.timezone,
    holiday: result.data.holiday,
    observedAt: new Date(result.data.t * 1000).toISOString(),
    retrievedAt: new Date(now).toISOString(),
    provider: "Finnhub",
  };
}

export async function getMarketStatus(): Promise<ProviderResult<MarketStatus | null>> {
  const key = apiKey();
  if (!key) return {data: null, state: "unconfigured", message: "Set FINNHUB_API_KEY for verified US market status."};
  if (statusCache && Date.now() - Date.parse(statusCache.retrievedAt) < 60_000) {
    return {state: "ok", data: statusCache};
  }
  if (!statusInFlight) {
    const url = new URL("https://finnhub.io/api/v1/stock/market-status");
    url.searchParams.set("exchange", "US");
    statusInFlight = transport.get(url, parseMarketStatus, {"X-Finnhub-Token": key})
      .then(status => {
        statusCache = status;
        return status;
      })
      .finally(() => { statusInFlight = undefined; });
  }
  try {
    return {data: await statusInFlight, state: "ok"};
  } catch (error) {
    return {data: null, state: "unavailable", message: failureMessage(error)};
  }
}

export function getFinnhubHealth() {
  return transport.health(Boolean(apiKey()), "FINNHUB_API_KEY is missing.");
}
