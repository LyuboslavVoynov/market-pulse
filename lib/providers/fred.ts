import { z } from "zod";
import { createTransport, failureMessage, ProviderError } from "./transport";
import { isIsoDate, type Freshness, type Observation, type ProviderResult } from "./types";

type FredGroup = "credit" | "rates" | "volatility" | "liquidity" | "macro";
type FredFrequency = "DAILY" | "WEEKLY" | "MONTHLY" | "QUARTERLY";
interface FredCatalogEntry {
  id: string;
  label: string;
  group: FredGroup;
  frequency: FredFrequency;
  displayUnit: string;
  sourceUrl: string;
}

const seriesCatalog = [
  ["BAMLH0A0HYM2", "US high yield OAS", "credit", "DAILY", "bp"],
  ["BAMLC0A0CM", "US investment grade OAS", "credit", "DAILY", "bp"],
  ["BAMLC0A4CBBB", "US BBB OAS", "credit", "DAILY", "bp"],
  ["BAMLC0A1CAAA", "US AAA OAS", "credit", "DAILY", "bp"],
  ["BAMLC0A2CAA", "US AA OAS", "credit", "DAILY", "bp"],
  ["BAMLC0A3CA", "US A OAS", "credit", "DAILY", "bp"],
  ["BAMLH0A1HYBB", "US BB OAS", "credit", "DAILY", "bp"],
  ["BAMLH0A2HYB", "US B OAS", "credit", "DAILY", "bp"],
  ["BAMLH0A3HYC", "US CCC and lower OAS", "credit", "DAILY", "bp"],
  ["BAMLC0A0CMEY", "US investment grade effective yield", "credit", "DAILY", "%"],
  ["BAMLH0A0HYM2EY", "US high yield effective yield", "credit", "DAILY", "%"],
  ["DGS1MO", "US Treasury 1 month", "rates", "DAILY", "%"],
  ["DGS3MO", "US Treasury 3 months", "rates", "DAILY", "%"],
  ["DGS6MO", "US Treasury 6 months", "rates", "DAILY", "%"],
  ["DGS1", "US Treasury 1 year", "rates", "DAILY", "%"],
  ["DGS2", "US Treasury 2 years", "rates", "DAILY", "%"],
  ["DGS5", "US Treasury 5 years", "rates", "DAILY", "%"],
  ["DGS10", "US Treasury 10 years", "rates", "DAILY", "%"],
  ["DGS20", "US Treasury 20 years", "rates", "DAILY", "%"],
  ["DGS30", "US Treasury 30 years", "rates", "DAILY", "%"],
  ["T10Y2Y", "10-year less 2-year Treasury yield", "rates", "DAILY", "bp"],
  ["T10Y3M", "10-year less 3-month Treasury yield", "rates", "DAILY", "bp"],
  ["DFII5", "US real 5-year Treasury yield", "rates", "DAILY", "%"],
  ["DFII10", "US real 10-year Treasury yield", "rates", "DAILY", "%"],
  ["DFF", "Effective federal funds rate (daily)", "rates", "DAILY", "%"],
  ["FEDFUNDS", "Effective federal funds rate (monthly)", "rates", "MONTHLY", "%"],
  ["SOFR", "Secured overnight financing rate", "rates", "DAILY", "%"],
  ["IORB", "Interest on reserve balances", "rates", "DAILY", "%"],
  ["T5YIE", "5-year breakeven inflation", "rates", "DAILY", "%"],
  ["T10YIE", "10-year breakeven inflation", "rates", "DAILY", "%"],
  ["VIXCLS", "Cboe VIX close", "volatility", "DAILY", "index"],
  ["VXVCLS", "Cboe S&P 500 three-month volatility index", "volatility", "DAILY", "index"],
  ["STLFSI4", "St. Louis Fed financial stress", "volatility", "WEEKLY", "index"],
  ["NFCI", "Chicago Fed financial conditions", "liquidity", "WEEKLY", "index"],
  ["ANFCI", "Adjusted Chicago Fed financial conditions", "liquidity", "WEEKLY", "index"],
  ["KCFSI", "Kansas City Fed financial stress", "volatility", "MONTHLY", "index"],
  ["WALCL", "Federal Reserve total assets", "liquidity", "WEEKLY", "USD millions"],
  ["WTREGEN", "Treasury General Account (week average)", "liquidity", "WEEKLY", "USD millions"],
  ["RRPONTSYD", "Overnight reverse repo", "liquidity", "DAILY", "USD billions"],
  ["WRESBAL", "Federal Reserve reserve balances", "liquidity", "WEEKLY", "USD millions"],
  ["M2SL", "M2 money stock", "liquidity", "MONTHLY", "USD billions"],
  ["CPIAUCSL", "Consumer price index", "macro", "MONTHLY", "index"],
  ["CPILFESL", "Core consumer price index", "macro", "MONTHLY", "index"],
  ["PCEPI", "PCE price index", "macro", "MONTHLY", "index"],
  ["PCEPILFE", "Core PCE price index", "macro", "MONTHLY", "index"],
  ["UNRATE", "Unemployment rate", "macro", "MONTHLY", "%"],
  ["PAYEMS", "Nonfarm payrolls", "macro", "MONTHLY", "thousands"],
  ["PPIFIS", "Final demand PPI", "macro", "MONTHLY", "index"],
  ["JTSJOL", "Job openings", "macro", "MONTHLY", "thousands"],
  ["A191RL1Q225SBEA", "Annualized real GDP growth", "macro", "QUARTERLY", "%"],
  ["DFEDTARU", "Fed target upper bound", "rates", "DAILY", "%"],
  ["ICSA", "Initial unemployment claims", "macro", "WEEKLY", "claims"],
  ["CCSA", "Continued unemployment claims", "macro", "WEEKLY", "claims"],
  ["INDPRO", "Industrial production", "macro", "MONTHLY", "index"],
  ["GDPC1", "Real gross domestic product", "macro", "QUARTERLY", "USD billions"],
  ["RSAFS", "Advance retail sales", "macro", "MONTHLY", "USD millions"],
  ["HOUST", "Housing starts", "macro", "MONTHLY", "thousands"],
  ["UMCSENT", "University of Michigan consumer sentiment", "macro", "MONTHLY", "index"],
  ["DCOILWTICO", "WTI crude oil spot price", "macro", "DAILY", "USD/barrel"],
  ["DTWEXBGS", "Broad trade-weighted US dollar", "macro", "DAILY", "index"],
] as const satisfies readonly (readonly [string, string, FredGroup, FredFrequency, string])[];

export const FRED_SERIES: Readonly<Record<string, FredCatalogEntry>> = Object.freeze(Object.fromEntries(
  seriesCatalog.map(([id, label, group, frequency, displayUnit]) => [
    id,
    Object.freeze({id, label, group, frequency, displayUnit, sourceUrl: `https://fred.stlouisfed.org/series/${id}`}),
  ]),
));

export const FRED_NOTICE = "This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.";
export const FRED_TERMS_URL = "https://fred.stlouisfed.org/legal/";

export function fredBasisPointScale(units: string | null | undefined): 1 | 100 | null {
  const normalized = units?.trim().toLowerCase().replace(/\s+/g, " ");
  if (!normalized) return null;
  if (/^(?:bps?|basis[ -]points?)$/.test(normalized)) return 1;
  if (/^(?:%|percent|percentage points?)$/.test(normalized)) return 100;
  return null;
}

export interface FredSeriesInfo extends FredCatalogEntry {
  units: string;
  firstObservation: string;
  lastObservation: string;
  lastUpdated: string;
  notes?: string;
}

export interface MacroQuery {
  start?: string;
  end?: string;
  limit?: number;
  asOf?: string;
  initialRelease?: boolean;
}

export interface MacroResult extends ProviderResult<Observation[]> {
  series: FredSeriesInfo | null;
  freshness: Freshness;
  retrievedAt?: string;
}

export interface EconomicRelease {
  id: number;
  name: string;
  date: string;
  sourceUrl: string;
  provider: "FRED";
}

interface EconomicCalendarQuery {
  start?: string;
  end?: string;
  limit?: number;
}

const transport = createTransport({provider: "FRED", minuteBudget: 36});
const apiKey = () => process.env.FRED_API_KEY?.trim();
const date = z.string().refine(isIsoDate);
const metadataSchema = z.object({
  seriess: z.array(z.object({
    id: z.string(),
    units: z.string().min(1),
    frequency_short: z.string(),
    observation_start: date,
    observation_end: date,
    last_updated: z.string().min(1),
    notes: z.string().optional(),
  })),
});
const observationsSchema = z.object({
  observations: z.array(z.object({date, value: z.string(), realtime_start: date})),
});
const releasesSchema = z.object({
  release_dates: z.array(z.object({release_id: z.number().int().positive(), release_name: z.string().min(1), date})),
});

function fredUrl(path: "series" | "series/observations", key: string, seriesId: string) {
  const url = new URL(`https://api.stlouisfed.org/fred/${path}`);
  url.search = new URLSearchParams({api_key: key, file_type: "json", series_id: seriesId}).toString();
  return url;
}

function parseMetadata(payload: unknown, catalog: FredCatalogEntry): FredSeriesInfo {
  const response = metadataSchema.safeParse(payload);
  const record = response.success ? response.data.seriess.find(series => series.id === catalog.id) : undefined;
  if (!record) throw new ProviderError("response", "FRED series metadata was missing or invalid.");
  if (catalog.displayUnit === "bp" && fredBasisPointScale(record.units) === null) {
    throw new ProviderError("response", "FRED did not report a recognized unit for this spread series.");
  }
  const frequency = ({D: "DAILY", W: "WEEKLY", M: "MONTHLY", Q: "QUARTERLY"} as const)[record.frequency_short as "D" | "W" | "M" | "Q"];
  if (!frequency) throw new ProviderError("response", "FRED returned an unsupported series frequency.");
  return {
    ...catalog,
    units: record.units,
    frequency,
    firstObservation: record.observation_start,
    lastObservation: record.observation_end,
    lastUpdated: record.last_updated,
    notes: record.notes,
  };
}

export function parseFredObservations(payload: unknown, query: Pick<MacroQuery, "asOf" | "initialRelease"> = {}): Observation[] {
  const response = observationsSchema.safeParse(payload);
  if (!response.success) throw new ProviderError("response", "FRED observation response did not match its documented schema.");
  const observations = new Map<string, Observation>();
  for (const record of response.data.observations) {
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(record.value)) continue;
    const value = Number(record.value);
    if (!Number.isFinite(value)) continue;
    if (query.asOf && (record.date > query.asOf || (query.initialRelease && record.realtime_start > query.asOf))) continue;
    observations.set(record.date, {
      date: record.date,
      value,
      ...(query.initialRelease
        ? {publicationDate: record.realtime_start, vintageDate: record.realtime_start}
        : query.asOf ? {vintageDate: query.asOf} : {}),
    });
  }
  return Array.from(observations.values()).sort((a, b) => a.date.localeCompare(b.date));
}

function observationFreshness(latestDate: string, frequency: FredFrequency, now = Date.now()): Freshness {
  const maxAgeDays = {DAILY: 5, WEEKLY: 14, MONTHLY: 70, QUARTERLY: 155}[frequency];
  return now - Date.parse(latestDate) > maxAgeDays * 86_400_000 ? "STALE" : frequency;
}

const inFlight = new Map<string, Promise<MacroResult>>();

export async function getMacroSeries(code: string, query: MacroQuery = {}): Promise<MacroResult> {
  const key = apiKey();
  const catalog = Object.hasOwn(FRED_SERIES, code) ? FRED_SERIES[code] : undefined;
  const empty = {data: [], series: null, freshness: "UNAVAILABLE"} as const satisfies Omit<MacroResult, "state">;
  if (!catalog) return {...empty, data: [], state: "unavailable", message: "This FRED series is outside the MarketPulse catalog."};
  if (!key) return {...empty, data: [], state: "unconfigured", message: "Set FRED_API_KEY to read this series."};
  const {start, end, asOf, initialRelease = false, limit = 252} = query;
  if ([start, end, asOf].some(value => value !== undefined && !isIsoDate(value))
    || (start && end && start > end) || (start && asOf && start > asOf)
    || !Number.isInteger(limit) || limit < 1 || limit > 10_000) {
    return {...empty, data: [], state: "unavailable", message: "Enter a valid date range and a limit from 1 to 10000."};
  }
  const requestId = JSON.stringify([code, start, end, asOf, initialRelease, limit]);
  const existing = inFlight.get(requestId);
  if (existing) return existing;
  const promise = (async (): Promise<MacroResult> => {
    try {
      const observationsUrl = fredUrl("series/observations", key, code);
      observationsUrl.searchParams.set("limit", String(limit));
      observationsUrl.searchParams.set("sort_order", "desc");
      if (start) observationsUrl.searchParams.set("observation_start", start);
      const observationEnd = end && asOf ? (end < asOf ? end : asOf) : end ?? asOf;
      if (observationEnd) observationsUrl.searchParams.set("observation_end", observationEnd);
      if (initialRelease) {
        observationsUrl.searchParams.set("output_type", "4");
        observationsUrl.searchParams.set("realtime_start", "1776-07-04");
        observationsUrl.searchParams.set("realtime_end", asOf ?? "9999-12-31");
      } else if (asOf) {
        observationsUrl.searchParams.set("realtime_start", asOf);
        observationsUrl.searchParams.set("realtime_end", asOf);
      }
      const [series, data] = await Promise.all([
        transport.get(fredUrl("series", key, code), payload => parseMetadata(payload, catalog)),
        transport.get(observationsUrl, payload => parseFredObservations(payload, {asOf, initialRelease})),
      ]);
      if (!data.length) return {...empty, data: [], series, state: "unavailable", message: "FRED has no reported values in this window."};
      const latest = data[data.length - 1];
      return {
        data,
        series,
        state: "ok",
        freshness: observationFreshness(latest.date, series.frequency),
        retrievedAt: new Date().toISOString(),
      };
    } catch (error) {
      return {...empty, data: [], state: "unavailable", message: failureMessage(error)};
    }
  })();
  inFlight.set(requestId, promise);
  try {
    return await promise;
  } finally {
    inFlight.delete(requestId);
  }
}

export function getFredHealth() {
  return transport.health(Boolean(apiKey()), "FRED_API_KEY is missing.");
}

async function fetchCalendar(key: string, start: string, end: string, limit: number, scheduled: boolean) {
  const url = new URL("https://api.stlouisfed.org/fred/releases/dates");
  url.search = new URLSearchParams({
    api_key: key,
    file_type: "json",
    realtime_start: start,
    realtime_end: end,
    sort_order: scheduled ? "asc" : "desc",
    limit: "1000",
    include_release_dates_with_no_data: String(scheduled),
  }).toString();
  return transport.get(url, payload => {
    const response = releasesSchema.safeParse(payload);
    if (!response.success) throw new ProviderError("response", "FRED calendar response did not match the documented schema.");
    const events = new Map<string, EconomicRelease>();
    for (const release of response.data.release_dates) {
      if (release.date < start || release.date > end) continue;
      events.set(`${release.release_id}/${release.date}`, {
        id: release.release_id,
        name: release.release_name,
        date: release.date,
        sourceUrl: `https://fred.stlouisfed.org/release?rid=${release.release_id}`,
        provider: "FRED",
      });
    }
    return Array.from(events.values()).sort((a, b) =>
      (scheduled ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)) || a.name.localeCompare(b.name),
    ).slice(0, limit);
  });
}

const easternDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
});

export async function getEconomicCalendar(query: EconomicCalendarQuery = {}): Promise<ProviderResult<EconomicRelease[]> & {retrievedAt?: string}> {
  const key = apiKey();
  if (!key) return {data: [], state: "unconfigured", message: "Set FRED_API_KEY to read published release dates."};
  const today = easternDate.format(new Date());
  const todayMs = Date.parse(today + "T00:00:00Z");
  const shifted = (days: number) => new Date(todayMs + days * 86_400_000).toISOString().slice(0, 10);
  const {start = today, end = shifted(30), limit = 75} = query;
  if (!isIsoDate(start) || !isIsoDate(end) || start > end || !Number.isInteger(limit) || limit < 1 || limit > 1000) {
    return {data: [], state: "unavailable", message: "Enter a valid calendar date range and a limit from 1 to 1000."};
  }
  try {
    const data = await fetchCalendar(key, start, end, limit, end >= today);
    if (data.length) return {data, state: "ok", retrievedAt: new Date().toISOString()};
    if (query.start || query.end) return {data, state: "unavailable", message: "FRED has no published release dates in this window."};
    const recent = await fetchCalendar(key, shifted(-14), shifted(-1), limit, false);
    return {
      data: recent,
      state: recent.length ? "partial" : "unavailable",
      message: recent.length
        ? "No upcoming release dates were returned. Showing recent historical release dates."
        : "FRED returned no upcoming or recent release dates.",
      retrievedAt: new Date().toISOString(),
    };
  } catch (error) {
    return {data: [], state: "unavailable", message: failureMessage(error)};
  }
}
