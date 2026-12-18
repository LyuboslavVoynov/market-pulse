import { z } from "zod";
import { calendarDate, percentile, roundMetric } from "../analytics/series";
import {
  createTransport,
  failureMessage,
  ProviderError,
} from "../providers/transport";
import type { ProviderResult } from "../providers/types";

const cftc = createTransport({
  provider: "CFTC",
  minuteBudget: 15,
  retries: 1,
  timeoutMs: 6500,
});
const CONTRACTS = {
  "13874A": "E-mini S&P 500",
  "209742": "E-mini Nasdaq-100",
  "239742": "E-mini Russell 2000",
  "12460+": "Dow Jones Industrial Average consolidated",
  "043602": "US 10-year Treasury note",
  "043607": "Ultra US 10-year Treasury note",
  "098662": "US dollar index",
  "1170E1": "VIX futures",
} as const;

const CATEGORIES = {
  Dealer: ["dealer_positions_long_all", "dealer_positions_short_all"],
  "Asset manager": ["asset_mgr_positions_long", "asset_mgr_positions_short"],
  "Leveraged money": ["lev_money_positions_long", "lev_money_positions_short"],
  "Other reportables": [
    "other_rept_positions_long",
    "other_rept_positions_short",
  ],
  "Non-reportables": [
    "nonrept_positions_long_all",
    "nonrept_positions_short_all",
  ],
} as const;

const COMMODITY_CONTRACTS = {
  "088691": "COMEX gold",
  "067651": "NYMEX light sweet crude oil",
} as const;

const COMMODITY_CATEGORIES = {
  "Producer or merchant": [
    "prod_merc_positions_long_all",
    "prod_merc_positions_short_all",
  ],
  "Swap dealer": ["swap_positions_long_all", "swap__positions_short_all"],
  "Managed money": [
    "m_money_positions_long_all",
    "m_money_positions_short_all",
  ],
  "Other reportables": [
    "other_rept_positions_long_all",
    "other_rept_positions_short_all",
  ],
  "Non-reportables": [
    "nonrept_positions_long_all",
    "nonrept_positions_short_all",
  ],
} as const;

const REPORTS = {
  financial: {
    dataset: "gpe5-46if",
    contracts: CONTRACTS,
    categories: CATEGORIES,
  },
  commodity: {
    dataset: "72hh-3qpy",
    contracts: COMMODITY_CONTRACTS,
    categories: COMMODITY_CATEGORIES,
  },
} as const;

type Report = keyof typeof REPORTS;
type Category = keyof typeof CATEGORIES | keyof typeof COMMODITY_CATEGORIES;

export interface CftcPositioning {
  code: string;
  contract: string;
  observationDate: string;
  publicationDate: string | null;
  category: Category;
  openInterest: number;
  long: number;
  short: number;
  net: number;
  netPercent: number;
  longShortRatio: number | null;
  change1w: number | null;
  change4w: number | null;
  change13w: number | null;
  percentile52w: number | null;
  percentile156w: number | null;
}

const count = z
  .union([
    z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    z.string().regex(/^\d+$/).transform(Number),
  ])
  .refine(Number.isSafeInteger);
const rowSchema = z
  .object({
    cftc_contract_market_code: z.string(),
    report_date_as_yyyy_mm_dd: z.string(),
    open_interest_all: count,
  })
  .catchall(z.unknown());

export function parseCftcRows(
  input: unknown,
  report: Report = "financial",
): CftcPositioning[] {
  const contracts: Readonly<Record<string, string>> = REPORTS[report].contracts;
  const categories: Readonly<
    Partial<Record<Category, readonly [string, string]>>
  > = REPORTS[report].categories;
  if (!Array.isArray(input))
    throw new ProviderError(
      "response",
      "CFTC did not return an array of positioning rows.",
    );
  const histories = new Map<string, Map<string, CftcPositioning>>();
  for (const candidate of input) {
    const parsed = rowSchema.safeParse(candidate);
    if (!parsed.success) continue;
    const row = parsed.data;
    const code = row.cftc_contract_market_code.trim();
    const observationDate = calendarDate(row.report_date_as_yyyy_mm_dd);
    if (
      !observationDate ||
      !Object.hasOwn(contracts, code) ||
      row.open_interest_all <= 0
    )
      continue;
    for (const category of Object.keys(categories) as Category[]) {
      const fields = categories[category];
      if (!fields) continue;
      const [longKey, shortKey] = fields;
      const read = (key: string) =>
        row[key] ??
        row[key.replace("__", "_")] ??
        row[key.replace("nonrept", "non_rept")];
      const long = count.safeParse(read(longKey));
      const short = count.safeParse(read(shortKey));
      if (
        !long.success ||
        !short.success ||
        long.data > row.open_interest_all ||
        short.data > row.open_interest_all
      )
        continue;
      const net = long.data - short.data;
      const key = code + ":" + category;
      const history = histories.get(key) ?? new Map();
      history.set(observationDate, {
        code,
        contract: contracts[code],
        observationDate,
        publicationDate: null,
        category,
        openInterest: row.open_interest_all,
        long: long.data,
        short: short.data,
        net,
        netPercent: roundMetric((100 * net) / row.open_interest_all),
        longShortRatio:
          short.data > 0 ? roundMetric(long.data / short.data, 3) : null,
        change1w: null,
        change4w: null,
        change13w: null,
        percentile52w: null,
        percentile156w: null,
      });
      histories.set(key, history);
    }
  }
  if (input.length && !histories.size)
    throw new ProviderError(
      "response",
      "No supported CFTC rows passed validation.",
    );
  const result = [];
  for (const history of histories.values()) {
    const sorted = [...history.values()].sort((a, b) =>
      a.observationDate.localeCompare(b.observationDate),
    );
    for (const [index, row] of sorted.entries()) {
      const historyChange = (weeks: number) => {
        const prior = sorted[index - weeks];
        if (!prior) return null;
        const elapsedDays =
          (Date.parse(row.observationDate) -
            Date.parse(prior.observationDate)) /
          86_400_000;
        return Math.abs(elapsedDays - weeks * 7) <= 3
          ? row.net - prior.net
          : null;
      };
      const historicalPercentile = (weeks: number) => {
        const cutoff = Date.parse(row.observationDate) - weeks * 7 * 86_400_000;
        const sample = sorted
          .slice(Math.max(index - weeks - 1, 0), index)
          .filter((prior) => Date.parse(prior.observationDate) >= cutoff)
          .map(({ netPercent }) => netPercent);
        return sample.length >= weeks - 4
          ? percentile(row.netPercent, sample)
          : null;
      };
      result.push({
        ...row,
        change1w: historyChange(1),
        change4w: historyChange(4),
        change13w: historyChange(13),
        percentile52w: historicalPercentile(52),
        percentile156w: historicalPercentile(156),
      });
    }
  }
  return result.sort(
    (a, b) =>
      b.observationDate.localeCompare(a.observationDate) ||
      a.code.localeCompare(b.code) ||
      a.category.localeCompare(b.category),
  );
}

const cache = new Map<Report, { expiresAt: number; data: CftcPositioning[] }>();
let pending: Promise<ProviderResult<CftcPositioning[]>> | undefined;

async function loadReport(report: Report): Promise<CftcPositioning[]> {
  const cached = cache.get(report);
  if (cached && cached.expiresAt > Date.now()) return cached.data;
  const deadline = new Date();
  deadline.setUTCFullYear(deadline.getUTCFullYear() - 4);
  const { dataset, contracts } = REPORTS[report];
  const url = new URL(
    "/resource/" + dataset + ".json",
    "https://publicreporting.cftc.gov",
  );
  const codes = Object.keys(contracts)
    .map((code) => "'" + code + "'")
    .join(",");
  url.searchParams.set(
    "$where",
    `cftc_contract_market_code IN (${codes}) AND report_date_as_yyyy_mm_dd >= '${deadline.toISOString().slice(0, 10)}T00:00:00'`,
  );
  url.searchParams.set(
    "$order",
    "report_date_as_yyyy_mm_dd DESC,cftc_contract_market_code",
  );
  url.searchParams.set("$limit", "2500");
  const token = process.env.CFTC_APP_TOKEN?.trim();
  const data = await cftc.get(
    url,
    (body) => parseCftcRows(body, report),
    token ? { "X-App-Token": token } : undefined,
  );
  if (!data.length)
    throw new ProviderError(
      "response",
      "CFTC returned no supported positions.",
    );
  cache.set(report, { data, expiresAt: Date.now() + 60 * 60 * 1000 });
  return data;
}

export async function getCftcPositioning(): Promise<
  ProviderResult<CftcPositioning[]>
> {
  if (process.env.ENABLE_CFTC === "false")
    return {
      state: "unconfigured",
      data: [],
      message: "CFTC ingestion is disabled.",
    };
  if (pending) return pending;
  const failures: Record<string, string> = {};
  const reportIds = Object.keys(REPORTS) as Report[];
  pending = Promise.all(
    reportIds.map(async (report) => {
      try {
        return await loadReport(report);
      } catch (error) {
        failures[report] = failureMessage(error);
        return cache.get(report)?.data ?? [];
      }
    }),
  )
    .then((results) => {
      const data = results
        .flat()
        .sort(
          (a, b) =>
            b.observationDate.localeCompare(a.observationDate) ||
            a.code.localeCompare(b.code) ||
            a.category.localeCompare(b.category),
        );
      return Object.keys(failures).length
        ? {
            state: data.length
              ? ("partial" as const)
              : ("unavailable" as const),
            data,
            failures,
            message: "Some CFTC reports could not be refreshed.",
          }
        : { state: "ok" as const, data };
    })
    .finally(() => {
      pending = undefined;
    });
  return pending;
}

export function getCftcHealth() {
  return cftc.health(
    process.env.ENABLE_CFTC !== "false",
    "CFTC ingestion is disabled.",
  );
}
