import type { SupabaseClient } from "@supabase/supabase-js";
import type { Freshness, Observation, ProviderHealth, Quote } from "../providers/types";
import { administratorDatabaseClient } from "./admin";

type QuoteRow = {
  provider: string;
  symbol: string;
  observed_at: string;
  retrieved_at: string;
  price: number;
  previous_close: number;
  open: number | null;
  high: number | null;
  low: number | null;
  change: number;
  change_percent: number;
  freshness: Freshness;
};

function quoteRow(quote: Quote): QuoteRow {
  return {
    provider: quote.provider,
    symbol: quote.symbol,
    observed_at: quote.observedAt,
    retrieved_at: quote.retrievedAt,
    price: quote.price,
    previous_close: quote.previousClose,
    open: quote.open,
    high: quote.high,
    low: quote.low,
    change: quote.change,
    change_percent: quote.changePercent,
    freshness: quote.freshness,
  };
}

function quoteFromRow(row: QuoteRow, freshness = row.freshness): Quote {
  return {
    provider: row.provider,
    symbol: row.symbol,
    observedAt: new Date(row.observed_at).toISOString(),
    retrievedAt: new Date(row.retrieved_at).toISOString(),
    price: row.price,
    previousClose: row.previous_close,
    open: row.open,
    high: row.high,
    low: row.low,
    change: row.change,
    changePercent: row.change_percent,
    freshness,
  };
}

export async function storeQuotes(quotes: readonly Quote[]): Promise<number | null> {
  const client = administratorDatabaseClient();
  if (!client || process.env.QUOTE_STORAGE_AUTHORIZED !== "true") return null;
  const unique = new Map<string, Quote>();
  for (const quote of quotes) {
    if (!["LIVE", "DELAYED", "DAILY", "STALE"].includes(quote.freshness)) continue;
    const key = `${quote.provider}/${quote.symbol}/${quote.observedAt}`;
    const prior = unique.get(key);
    if (!prior || prior.retrievedAt < quote.retrievedAt) unique.set(key, quote);
  }

  let written = 0;
  const rows = Array.from(unique.values(), quoteRow);
  for (let offset = 0; offset < rows.length; offset += 100) {
    const { data, error } = await client.rpc("store_market_quotes", { quotes: rows.slice(offset, offset + 100) });
    if (error) throw new Error("Could not persist the quote batch.");
    written += Number(data);
  }
  return written;
}

type MacroWrite = {
  code: string;
  provider?: string;
  name?: string | null;
  units?: string | null;
  frequency?: string | null;
  observations: readonly Observation[];
  retrievedAt?: string;
};

export async function storeMacroSeries(series: MacroWrite): Promise<number | null> {
  const client = administratorDatabaseClient();
  const provider = series.provider ?? "FRED";
  if (!client || (provider.toUpperCase() === "FRED" && process.env.FRED_STORAGE_AUTHORIZED !== "true")) return null;
  const retrievedAt = series.retrievedAt ?? new Date().toISOString();
  const unique = new Map<string, Observation>();
  for (const point of series.observations) unique.set(`${point.date}/${point.vintageDate ?? ""}`, point);
  const rows = Array.from(unique.values(), (point) => ({
    observation_date: point.date,
    publication_date: point.publicationDate ?? null,
    vintage_date: point.vintageDate ?? null,
    value: point.value,
  }));
  let written = 0;
  for (let offset = 0; offset < rows.length; offset += 500) {
    const { data, error } = await client.rpc("store_macro_batch", {
      p_provider: provider,
      p_code: series.code,
      p_name: series.name ?? null,
      p_units: series.units ?? null,
      p_frequency: series.frequency ?? null,
      p_retrieved_at: retrievedAt,
      observations: rows.slice(offset, offset + 500),
    });
    if (error) throw new Error("Could not persist the macro observation batch.");
    written += Number(data);
  }
  return written;
}

export async function storeProviderHealth(health: ProviderHealth) {
  const client = administratorDatabaseClient();
  if (!client) return null;

  const { error } = await client.rpc("record_provider_health", {
    p_provider: health.provider,
    p_state: health.state,
    p_checked_at: new Date().toISOString(),
    p_last_success_at: health.lastSuccess,
    p_request_count: health.requestCount,
    p_failed_requests: health.failedRequests,
    p_remaining_minute_budget: health.remainingMinuteBudget,
  });
  if (error) throw new Error("Could not persist provider health.");
  return true;
}

export async function readStoredQuotes(symbols: readonly string[]) {
  if (process.env.QUOTE_STORAGE_AUTHORIZED !== "true" || !symbols.length) return [];
  const client = administratorDatabaseClient();
  if (!client) return [];
  const { data, error } = await client.rpc("latest_market_quotes", { p_symbols: [...new Set(symbols)].slice(0, 100) });
  if (error) throw new Error("Could not read saved quotes.");
  return (data as QuoteRow[]).map((row) => quoteFromRow(row, "STALE"));
}

type ReadMacroOptions = {
  start?: string;
  end?: string;
  limit?: number;
  asOf?: string;
  provider?: string;
};

type MacroRow = {
  observation_date: string;
  publication_date: string | null;
  vintage_date: string | null;
  value: number;
  retrieved_at: string;
  units: string | null;
  frequency: string | null;
};

export async function readStoredMacroSeries(
  code: string, { start, end, limit = 252, asOf, provider = "FRED" }: ReadMacroOptions = {},
) {
  if (provider.toUpperCase() === "FRED" && process.env.FRED_STORAGE_AUTHORIZED !== "true") return null;
  const client = administratorDatabaseClient();
  if (!client) return null;
  const { data, error } = await client.rpc("latest_macro_observations", {
    p_provider: provider,
    p_code: code,
    p_start: start ?? null,
    p_end: end ?? null,
    p_as_of: asOf ?? null,
    p_limit: limit,
  });
  if (error) throw new Error("Could not read saved macro observations.");
  const rows = data as MacroRow[];
  if (!rows.length) return null;
  const [latest] = rows;
  const observations: Observation[] = [...rows].reverse().map(row => ({
    date: row.observation_date,
    value: row.value,
    ...(row.publication_date ? { publicationDate: row.publication_date } : {}),
    ...(row.vintage_date ? { vintageDate: row.vintage_date } : {}),
  }));
  return { observations, units: latest.units, frequency: latest.frequency, retrievedAt: new Date(latest.retrieved_at).toISOString() };
}

export async function readStoredProviderHealth(client: SupabaseClient) {
  const { data, error } = await client.from("provider_health").select("*").order("provider");
  if (error) throw new Error("Could not read provider health.");
  return data.map((row): ProviderHealth => ({
    provider: row.provider,
    state: row.state,
    lastSuccess: row.last_success_at,
    requestCount: row.request_count,
    failedRequests: row.failed_requests,
    remainingMinuteBudget: row.remaining_minute_budget,
  }));
}

export async function evaluateStoredAlerts(observation: {
  indicator: string;
  value: number;
  observedAt: string;
  observationKey: string;
  sourceData: Record<string, unknown>;
}) {
  const client = administratorDatabaseClient();
  if (!client) return null;
  const { data, error } = await client.rpc("evaluate_alert_rules", {
    p_indicator: observation.indicator,
    p_value: observation.value,
    p_observed_at: observation.observedAt,
    p_observation_key: observation.observationKey,
    p_source_data: observation.sourceData,
  });
  if (error) throw new Error("Could not evaluate stored alert rules.");
  return Number(data);
}
