import { getAlpacaQuotes } from "../providers/alpaca";
import type { Quote } from "../providers/types";
import type { Metric } from "./model";
import { instrumentNames, sectorSymbols, benchmarkSymbols } from "./navigation";

const instruments = [...benchmarkSymbols, ...sectorSymbols, "DIA", "GLD", "USO", "UUP", "EFA", "IEF"];
function quoteMetric(symbol:string,quote?:Quote):Metric {
  return {symbol,name:instrumentNames[symbol] ?? symbol,value:quote?.price ?? null,
    previousClose:quote?.previousClose, previousDate:quote?.previousDate,
    change:quote?.changePercent ?? null, freshness:quote?.freshness.toLowerCase() ?? "Unavailable",
    provider:quote?.provider, asOf:quote?.observedAt, refreshedAt:quote?.retrievedAt};
}

export async function getPrices() {
  const quotes = await getAlpacaQuotes(instruments);
  const bySymbol = new Map(quotes.data.map(quote => [quote.symbol, quote]));
  return {checkedAt:Date.now(), instruments:instruments.map(symbol => quoteMetric(symbol, bySymbol.get(symbol)))};
}
