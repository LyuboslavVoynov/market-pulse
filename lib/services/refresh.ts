import { subDays } from "date-fns";
import { evaluateStoredAlerts, storeMacroSeries, storeProviderHealth, storeQuotes } from "@/lib/db/market";
import { FRED_SERIES, fredBasisPointScale, getMacroSeries, getMarketQuotes, getProviderHealth, marketQuoteProvider } from "@/lib/providers/market";
import { watchlist } from "@/lib/dashboard/navigation";

export type RefreshMode = "quotes" | "fred" | "all";
const operationalSeries = ["BAMLH0A0HYM2", "BAMLC0A0CM", "BAMLC0A4CBBB", "VIXCLS", "DGS10", "NFCI", "WALCL", "WTREGEN", "RRPONTSYD"];

export async function refreshProviders(mode: RefreshMode, backfill = false) {
  const result = { quoteWrites: 0, macroWrites: 0, alertsCreated: 0, sources: [] as { provider: string; state: string }[] };
  if (mode === "quotes" || mode === "all") {
    const quotes = await getMarketQuotes(watchlist);
    result.sources.push({ provider: marketQuoteProvider(), state: quotes.state });
    result.quoteWrites = await storeQuotes(quotes.data) ?? 0;
    if (process.env.QUOTE_STORAGE_AUTHORIZED === "true") {
      for (const quote of quotes.data) {
        if (quote.freshness === "STALE") continue;
        result.alertsCreated += await evaluateStoredAlerts({
          indicator: quote.symbol, value: quote.price, observedAt: quote.observedAt,
          observationKey: quote.observedAt, sourceData: { provider: quote.provider, unit: "USD" },
        }) ?? 0;
      }
    }
  }
  if (mode === "fred" || mode === "all") {
    if (process.env.FRED_STORAGE_AUTHORIZED !== "true") {
      result.sources.push({ provider: "FRED", state: "retention disabled" });
    } else {
      const start = subDays(new Date(), backfill ? 800 : 30).toISOString().slice(0, 10);
      for (const code of operationalSeries) {
        const response = await getMacroSeries(code, { start });
        result.sources.push({ provider: "FRED " + code, state: response.state });
        result.macroWrites += await storeMacroSeries({
          code, name: response.series?.label, units: response.series?.units,
          frequency: response.series?.frequency, observations: response.data, retrievedAt: response.retrievedAt,
        }) ?? 0;
        const latest = response.data.at(-1);
        if (!latest || response.freshness === "STALE" || response.state !== "ok") continue;
        const scale = FRED_SERIES[code]?.displayUnit === "bp" ? fredBasisPointScale(response.series?.units) : 1;
        if (scale === null) continue;
        result.alertsCreated += await evaluateStoredAlerts({
          indicator: code, value: latest.value * scale, observedAt: latest.publicationDate ?? latest.date,
          observationKey: latest.date, sourceData: { provider: "FRED", unit: FRED_SERIES[code]?.displayUnit },
        }) ?? 0;
      }
    }
  }
  for (const provider of getProviderHealth()) await storeProviderHealth(provider);
  return result;
}
