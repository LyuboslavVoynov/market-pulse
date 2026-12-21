import { z } from "zod";
import { createTransport, failureMessage, ProviderError } from "./transport";
import { normaliseSymbol, type ProviderResult, type Quote } from "./types";

export const ALPACA_PROVIDER = "Alpaca IEX";
const transport = createTransport({ provider: ALPACA_PROVIDER, minuteBudget: 60 });
const credentialsMessage = "Set ALPACA_API_KEY_ID and ALPACA_API_SECRET_KEY to retrieve IEX snapshots.";
const positivePrice = z.number().finite().positive();
const timestamp = z.iso.datetime({ offset: true }).transform(Date.parse).pipe(z.number().finite());
const tradeSchema = z.object({ t: timestamp, p: positivePrice });
const barSchema = z.object({ t: timestamp, c: positivePrice, o: positivePrice.optional(), h: positivePrice.optional(), l: positivePrice.optional() });
const snapshotSchema = z.object({ latestTrade: tradeSchema, dailyBar: z.unknown(), prevDailyBar: z.unknown() });
const responseSchema = z.record(z.string(), z.unknown());
const easternDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
});

export function alpacaCredentials() {
  const key = process.env.ALPACA_API_KEY_ID?.trim();
  const secret = process.env.ALPACA_API_SECRET_KEY?.trim();
  return key && secret ? { "APCA-API-KEY-ID": key, "APCA-API-SECRET-KEY": secret } : undefined;
}

export function hasAlpacaCredentials() {
  return Boolean(alpacaCredentials());
}

function parseSnapshot(symbol: string, payload: unknown, now: number): Quote | undefined {
  const snapshot = snapshotSchema.safeParse(payload);
  if (!snapshot.success) return;
  const trade = snapshot.data.latestTrade;
  if (trade.t > now + 300_000) return;

  const tradeDate = easternDate.format(trade.t);
  const bars = [snapshot.data.dailyBar, snapshot.data.prevDailyBar]
    .map(raw => barSchema.safeParse(raw))
    .flatMap(result => result.success ? [result.data] : []);
  const current = bars.find(bar => easternDate.format(bar.t) === tradeDate);
  const previous = bars.filter(bar => easternDate.format(bar.t) < tradeDate)
    .sort((left, right) => right.t - left.t)[0];
  if (!previous) return;

  const change = trade.p - previous.c;
  const stale = now - trade.t > 20 * 60_000;
  return {
    symbol, price: trade.p, previousClose: previous.c,
    open: current?.o ?? null, high: current?.h ?? null, low: current?.l ?? null,
    change, changePercent: change / previous.c * 100,
    observedAt: new Date(trade.t).toISOString(), retrievedAt: new Date(now).toISOString(),
    provider: ALPACA_PROVIDER, freshness: stale ? "STALE" : "DELAYED",
    freshnessNote: stale ? "The latest IEX trade is more than 20 minutes old." : "Periodically polled IEX trade snapshot.",
  };
}

export async function getAlpacaQuotes(symbols: readonly string[]): Promise<ProviderResult<Quote[]> & { authorizationDeniedSymbols?: string[] }> {
  const headers = alpacaCredentials();
  if (!headers) return { data: [], state: "unconfigured", message: credentialsMessage };
  const normalized = symbols.map(normaliseSymbol);
  const selected = [...new Set(normalized.filter(symbol => symbol !== null))];
  if (normalized.includes(null) || selected.length < 1 || selected.length > 24) {
    return { data: [], state: "unavailable", message: "Supply 1–24 supported ticker symbols." };
  }

  const url = new URL("https://data.alpaca.markets/v2/stocks/snapshots");
  url.searchParams.set("symbols", selected.join(","));
  url.searchParams.set("feed", "iex");
  try {
    return await transport.get(url, payload => {
      const response = responseSchema.safeParse(payload);
      if (!response.success) throw new ProviderError("response", "Alpaca returned an invalid snapshots response.");
      const data: Quote[] = [];
      const failures: Record<string, string> = {};
      const now = Date.now();
      for (const symbol of selected) {
        const quote = parseSnapshot(symbol, response.data[symbol], now);
        if (quote) data.push(quote);
        else failures[symbol] = "No usable IEX trade and prior close were available.";
      }
      if (!data.length) throw new ProviderError("response", "No usable IEX trades and prior closes were available.");
      return data.length === selected.length ? { data, state: "ok" } : { data, state: "partial", failures };
    }, headers);
  } catch (error) {
    return {
      data: [], state: "unavailable", message: failureMessage(error),
      ...(error instanceof ProviderError && error.kind === "authorization" ? { authorizationDeniedSymbols: selected } : {}),
    };
  }
}

export function getAlpacaHealth() {
  return transport.health(hasAlpacaCredentials(), credentialsMessage);
}
