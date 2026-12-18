import { getFinnhubHealth } from "./finnhub";
import { getFredHealth } from "./fred";
import { getHistoryHealth } from "./history";
import { getPublicEconomicsHealth } from "./public-economics";
import type { ProviderHealth } from "./types";

export { getMarketQuotes, getMarketStatus } from "./finnhub";
export { FRED_SERIES, FRED_NOTICE, FRED_TERMS_URL, fredBasisPointScale, getMacroSeries, getEconomicCalendar } from "./fred";
export type { EconomicRelease, FredSeriesInfo, MacroQuery, MacroResult } from "./fred";
export { getMarketHistory } from "./history";
export { getNyFedSofr, getTreasuryCashBalance } from "./public-economics";
export type { PublicMacroResult } from "./public-economics";
export type { Freshness, HistoricalPrice, MarketStatus, Observation, ProviderHealth, ProviderResult, Quote } from "./types";

export function getProviderHealth(): ProviderHealth[] {
  return [getFredHealth(), getFinnhubHealth(), ...getHistoryHealth(), ...getPublicEconomicsHealth()];
}
