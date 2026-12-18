import { z } from "zod";
import { createTransport, failureMessage, ProviderError } from "./transport";
import { isIsoDate, type Freshness, type Observation, type ProviderResult } from "./types";

interface PublicSeries {
  id: string;
  label: string;
  unit: string;
  provider: string;
  sourceUrl: string;
  notice?: string;
  termsUrl?: string;
}

export interface PublicMacroResult extends ProviderResult<Observation[]> {
  series: PublicSeries;
  freshness: Freshness;
  retrievedAt?: string;
}

interface TreasuryCashQuery {
  start?: string;
  end?: string;
  limit?: number;
}

const NY_FED_TERMS = "https://www.newyorkfed.org/privacy/termsofuse";
const termsNotice = "The SOFR data is subject to the Terms of Use posted at newyorkfed.org. The New York Fed is not responsible for publication of SOFR data by MarketPulse, does not endorse any particular republication, and has no liability for your use.";
const dataLicenseNotice = "SOFR data is calculated using data provided under a license granted to the New York Fed by DTCC Solutions LLC. DTCC Solutions LLC, its affiliates, and its data sources have no liability for the content of this material.";
const sofrSeries: PublicSeries = {
  id: "NYFED_SOFR",
  label: "Secured overnight financing rate",
  unit: "%",
  provider: "New York Fed",
  sourceUrl: "https://www.newyorkfed.org/markets/reference-rates/sofr",
  notice: termsNotice + " " + dataLicenseNotice,
  termsUrl: NY_FED_TERMS,
};
const tgaSeries: PublicSeries = {
  id: "TREASURY_TGA_CLOSE",
  label: "Treasury General Account daily close",
  unit: "USD millions",
  provider: "U.S. Treasury Fiscal Data",
  sourceUrl: "https://fiscaldata.treasury.gov/datasets/daily-treasury-statement/operating-cash-balance/",
};
const nyFed = createTransport({provider: sofrSeries.provider, minuteBudget: 12});
const treasury = createTransport({provider: tgaSeries.provider, minuteBudget: 12});
const date = z.string().refine(isIsoDate);
const sofrSchema = z.object({
  refRates: z.array(z.object({effectiveDate: date, type: z.literal("SOFR"), percentRate: z.number().finite()})),
});
const tgaSchema = z.object({
  data: z.array(z.object({record_date: date, account_type: z.string(), open_today_bal: z.string().nullable()})),
});

const reportingChange = "2022-04-18";
const closingCategory = "Treasury General Account (TGA) Closing Balance";
const easternDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
});

function completedObservationResult(data: Observation[], series: PublicSeries, message?: string): PublicMacroResult {
  const byDate = new Map(data.map(item => [item.date, item]));
  const ordered = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  const latest = ordered.at(-1);
  if (!latest) {
    return {
      data: [],
      state: "unavailable",
      series,
      freshness: "UNAVAILABLE",
      message: message ?? "No published observations were returned for the requested window.",
    };
  }
  return {
    data: ordered,
    state: "ok",
    series,
    freshness: Date.now() - Date.parse(latest.date) > 5 * 86_400_000 ? "STALE" : "DAILY",
    retrievedAt: new Date().toISOString(),
    ...(message ? {message} : {}),
  };
}

function unavailable(series: PublicSeries, message: string): PublicMacroResult {
  return {data: [], state: "unavailable", series, freshness: "UNAVAILABLE", message};
}

export async function getNyFedSofr(limit = 60): Promise<PublicMacroResult> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 365) {
    return unavailable(sofrSeries, "Choose a SOFR history limit from 1 to 365 sessions.");
  }
  const url = new URL(`https://markets.newyorkfed.org/api/rates/secured/sofr/last/${limit}.json`);
  try {
    const rows = await nyFed.get(url, payload => {
      const result = sofrSchema.safeParse(payload);
      if (!result.success) throw new ProviderError("response", "New York Fed SOFR response did not match the documented schema.");
      return result.data.refRates.map(row => ({date: row.effectiveDate, value: row.percentRate}));
    });
    const today = easternDate.format(new Date());
    return completedObservationResult(rows.filter(point => point.date <= today), sofrSeries);
  } catch (error) {
    return unavailable(sofrSeries, failureMessage(error));
  }
}

export async function getTreasuryCashBalance(query: TreasuryCashQuery = {}): Promise<PublicMacroResult> {
  const today = easternDate.format(new Date());
  const {start = reportingChange, end = today, limit = 60} = query;
  if (!isIsoDate(start) || !isIsoDate(end) || start > end || end < reportingChange || start > today
    || !Number.isInteger(limit) || limit < 1 || limit > 365) {
    return unavailable(tgaSeries, "Choose a date range containing sessions from 18 April 2022 onward and a limit from 1 to 365.");
  }
  const lower = start > reportingChange ? start : reportingChange;
  const upper = end < today ? end : today;
  const url = new URL("https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/dts/operating_cash_balance");
  url.search = new URLSearchParams({
    fields: "record_date,account_type,open_today_bal",
    filter: `account_type:eq:${closingCategory},record_date:gte:${lower},record_date:lte:${upper}`,
    sort: "-record_date",
    "page[size]": String(limit),
  }).toString();
  try {
    const rows = await treasury.get(url, payload => {
      const result = tgaSchema.safeParse(payload);
      if (!result.success) throw new ProviderError("response", "Treasury Fiscal Data response did not match the documented schema.");
      return result.data.data.flatMap(row => {
        if (row.account_type !== closingCategory || row.record_date < lower || row.record_date > upper
          || !row.open_today_bal || !/^-?\d+(?:\.\d+)?$/.test(row.open_today_bal)) return [];
        const value = Number(row.open_today_bal);
        return Number.isFinite(value) ? [{date: row.record_date, value}] : [];
      });
    });
    return completedObservationResult(rows, tgaSeries);
  } catch (error) {
    return unavailable(tgaSeries, failureMessage(error));
  }
}

export function getPublicEconomicsHealth() {
  return [nyFed.health(true, ""), treasury.health(true, "")];
}
