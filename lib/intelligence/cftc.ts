import { z } from "zod";
import { calendarDate, roundMetric } from "../analytics/series";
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
const categories = {
  "Asset manager":["asset_mgr_positions_long","asset_mgr_positions_short"],
  "Leveraged money":["lev_money_positions_long","lev_money_positions_short"],
} as const;
type Position = {observationDate:string; category:string; netPercent:number};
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


export function parseCftcRows(input:unknown):Position[] {
  if (!Array.isArray(input)) throw new ProviderError("response","Invalid CFTC response");
  const positions = new Map<string,Position>();
  for (const item of input) {
    const parsed = rowSchema.safeParse(item);
    if (!parsed.success) continue;
    const row = parsed.data;
    const observationDate = calendarDate(row.report_date_as_yyyy_mm_dd);
    if (row.cftc_contract_market_code.trim() !== "13874A" || !observationDate || !row.open_interest_all) continue;
    for (const [category,[longKey,shortKey]] of Object.entries(categories)) {
      const long = count.safeParse(row[longKey]), short = count.safeParse(row[shortKey]);
      if (!long.success || !short.success || Math.max(long.data,short.data) > row.open_interest_all) continue;
      positions.set(category+observationDate,{observationDate,category,netPercent:roundMetric(100*(long.data-short.data)/row.open_interest_all)});
    }
  }
  if (!positions.size) throw new ProviderError("response","Missing S&P futures positions");
  return [...positions.values()].sort((a,b)=>b.observationDate.localeCompare(a.observationDate));
}

let cache: {until:number;data:Position[]} | undefined;

export async function getCftcPositioning():Promise<ProviderResult<Position[]>> {
  if(cache && cache.until > Date.now()) return {data:cache.data,state:"ok"};
  const url = new URL("https://publicreporting.cftc.gov/resource/gpe5-46if.json");
  url.searchParams.set("$where","cftc_contract_market_code = '13874A'");
  url.searchParams.set("$order","report_date_as_yyyy_mm_dd DESC");
  url.searchParams.set("$limit","10");
  try {
    const data = await cftc.get(url,parseCftcRows);
    cache = {data,until:Date.now()+3600000};
    return {data,state:"ok"};
  } catch(error) {
    return {data:[],state:"unavailable",message:failureMessage(error)};
  }
}
