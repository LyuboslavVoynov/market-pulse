import { ALPACA_PROVIDER, getAlpacaHealth, getAlpacaQuotes, hasAlpacaCredentials } from "./alpaca";
import { getFinnhubHealth, getMarketQuotes as getFinnhubQuotes } from "./finnhub";
import { getFredHealth } from "./fred";
import { getHistoryHealth } from "./history";
import { getPublicEconomicsHealth } from "./public-economics";
import type { ProviderHealth } from "./types";

export { getMarketStatus } from "./finnhub";
export { FRED_SERIES, FRED_NOTICE, FRED_TERMS_URL, fredBasisPointScale, getMacroSeries, getEconomicCalendar } from "./fred";
export type { EconomicRelease, FredSeriesInfo, MacroQuery, MacroResult } from "./fred";
export { getMarketHistory } from "./history";
export { getNyFedSofr, getTreasuryCashBalance } from "./public-economics";
export type { PublicMacroResult } from "./public-economics";
export type { Freshness, HistoricalPrice, MarketStatus, Observation, ProviderHealth, ProviderResult, Quote } from "./types";

export function marketQuoteProvider() {
  return !process.env.FINNHUB_API_KEY?.trim() && hasAlpacaCredentials() ? ALPACA_PROVIDER : "Finnhub";
}

export function getMarketQuotes(symbols: readonly string[]) {
  return marketQuoteProvider() === ALPACA_PROVIDER ? getAlpacaQuotes(symbols) : getFinnhubQuotes(symbols);
}

export function getProviderHealth(): ProviderHealth[] {
  return [getFredHealth(), getFinnhubHealth(), getAlpacaHealth(), ...getHistoryHealth(), ...getPublicEconomicsHealth()];
}
