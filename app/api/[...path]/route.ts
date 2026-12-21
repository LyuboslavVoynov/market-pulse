import { NextResponse } from "next/server";
import { z } from "zod";
import { getAccess } from "@/lib/db/auth";
import { readCdsTransactions, storeCdsTransactions } from "@/lib/db/cds";
import { listAlerts, listAlertRules, listWatchlists, saveWatchlist, saveAlertRule, acknowledgeAlert } from "@/lib/db/private";
import { demoEnabled, getDashboard, marketMacroSeries, marketQuotes } from "@/lib/dashboard/server";
import { demoDashboard } from "@/lib/dashboard/demo";
import { navigation, watchlist, type Section } from "@/lib/dashboard/navigation";
import { getMarketSummary } from "@/lib/dashboard/summary";
import { getPulse } from "@/lib/dashboard/pulse";
import { getEconomicCalendar, getMarketHistory, getMarketStatus, getNyFedSofr, getProviderHealth, getTreasuryCashBalance, FRED_SERIES } from "@/lib/providers/market";
import { isIsoDate, normaliseSymbol } from "@/lib/providers/types";
import { DTCC_MAX_BYTES, getCftcHealth, getCftcPositioning, getSecFilings, getSecHoldings, parseDtccCsv } from "@/lib/intelligence";
import { refreshProviders } from "@/lib/services/refresh";
import { allowRequest, limitedBody, mediaType, sameOrigin, validCronSecret } from "@/lib/services/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Context = { params: Promise<{ path: string[] }> };
const pathSet = new Set<Section>(navigation.flatMap(group => group.items.map(item => item[2])));
const symbolSchema = z.string().transform(normaliseSymbol).pipe(z.string());
const dateSchema = z.string().refine(isIsoDate);
const rangeSchema = z.object({
  start: dateSchema.optional(), end: dateSchema.optional(),
  limit: z.coerce.number().int().min(1).max(1000).optional(),
}).refine(value => !value.start || !value.end || value.start <= value.end);
const publicMacroLimit = z.coerce.number().int().min(1).max(365).optional();
const treasuryRangeSchema = rangeSchema.safeExtend({ limit: publicMacroLimit });

function respond(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function fail(status: number, code: string, message: string) {
  return respond({ error: { code, message } }, status);
}

async function jsonInput(request: Request) {
  if (mediaType(request) !== "application/json") return null;
  const bytes = await limitedBody(request, 8192);
  if (!bytes) return null;
  try { return JSON.parse(bytes.toString("utf8")) as unknown; } catch { return null; }
}

export async function GET(request: Request, context: Context) {
  const access = await getAccess();
  if (access.mode === "unconfigured") return fail(503, "setup_required", "Configure Supabase to enable this deployment.");
  if (access.mode === "unauthenticated") return fail(401, "unauthenticated", "Sign in to view market data.");
  const route = (await context.params).path.join("/");
  const params = new URL(request.url).searchParams;
  if (!allowRequest(`read:${access.mode === "authenticated" ? access.userId : "local"}`, 45)) return fail(429, "rate_limit", "Too many requests. Retry shortly.");
  try {
    switch (route) {
      case "market/pulse": return respond(demoEnabled() ? { index: null, stories: [], today: null } : await getPulse());
      case "market/summary": {
        const days = z.coerce.number().int().min(1).max(366).safeParse(params.get("days") ?? 31);
        if (!days.success) return fail(400, "invalid_range", "Choose a range from 1 to 366 days.");
        return respond(await getMarketSummary(access, days.data));
      }
      case "dashboard": {
        const section = params.get("section") ?? "overview";
        if (!pathSet.has(section as Section)) return fail(400, "invalid_section", "Choose an available dashboard section.");
        const days = z.coerce.number().int().min(1).max(366).safeParse(params.get("days") ?? 31);
        const rawSymbol = params.get("symbol");
        const symbol = rawSymbol ? normaliseSymbol(rawSymbol) : undefined;
        if (!days.success || (rawSymbol && !symbol)) return fail(400, "invalid_query", "Enter a valid date range and symbol.");
        return respond(await getDashboard(section as Section, days.data, access, symbol ?? undefined));
      }
      case "market/overview": return respond(await getDashboard("overview", 31, access));
      case "market/status": return respond(demoEnabled() ? {data: null, state: "demo"} : await getMarketStatus());
      case "market/quotes": {
        const parsed = z.array(symbolSchema).min(1).max(24).safeParse(params.get("symbols")?.split(",") ?? [...watchlist]);
        if (!parsed.success) return fail(400, "invalid_symbols", "Enter up to 24 valid ticker symbols.");
        if (demoEnabled()) return respond({ data: demoDashboard(parsed.data).quotes, state: "demo" });
        return respond(await marketQuotes(parsed.data, access));
      }
      case "market/history":
      case "macro/series": {
        if (demoEnabled()) return respond({state: "demo", data: []});
        const parsed = rangeSchema.safeParse(Object.fromEntries(params));
        if (!parsed.success) return fail(400, "invalid_range", "Enter a valid observation date range.");
        if (route === "macro/series") {
          const code = params.get("code") ?? "";
          if (!Object.hasOwn(FRED_SERIES, code)) return fail(400, "invalid_series", "Choose a supported FRED series.");
          return respond(await marketMacroSeries(code, access, parsed.data));
        }
        const symbol = normaliseSymbol(params.get("symbol") ?? "");
        if (!symbol) return fail(400, "invalid_symbol", "Choose a valid ticker symbol.");
        return respond(await getMarketHistory(symbol, parsed.data));
      }
      case "credit/spreads": return respond((await getDashboard("credit", 31, access)).credit);
      case "macro/liquidity": return respond((await getDashboard("macro", 93, access)).charts.macro);
      case "macro/sofr": {
        const limit = publicMacroLimit.safeParse(params.get("limit") ?? undefined);
        if (!limit.success) return fail(400, "invalid_limit", "Choose a limit from 1 to 365 sessions.");
        return respond(demoEnabled() ? { state: "demo", data: [] } : await getNyFedSofr(limit.data));
      }
      case "macro/treasury-cash": {
        const query = treasuryRangeSchema.safeParse(Object.fromEntries(params));
        if (!query.success) return fail(400, "invalid_range", "Choose a valid date range and a limit from 1 to 365 sessions.");
        return respond(demoEnabled() ? { state: "demo", data: [] } : await getTreasuryCashBalance(query.data));
      }
      case "volatility": return respond(await getDashboard("volatility", 93, access));
      case "breadth": return respond((await getDashboard("breadth", 93, access)).tables);
      case "rotation": return respond(await getDashboard("rotation", 93, access));
      case "risk/score": return respond((await getDashboard("risk", 31, access)).risk);
      case "briefing": return respond(await getDashboard("briefing", 31, access));
      case "calendar": return respond(demoEnabled() ? {state: "demo", data: []} : await getEconomicCalendar());
      case "cds/transactions": {
        if (access.mode !== "authenticated") return respond([]);
        const before = params.get("before") ?? undefined;
        if (before && !z.iso.datetime({offset: true}).safeParse(before).success) return fail(400, "invalid_date", "Use an ISO timestamp for pagination.");
        return respond(await readCdsTransactions(access, { before, limit: 100 }));
      }
      case "positioning/cot": {
        if (demoEnabled()) return respond({state: "demo", data: []});
        const offset = z.coerce.number().int().min(0).max(100_000).safeParse(params.get("offset") ?? 0);
        if (!offset.success) return fail(400, "invalid_offset", "Use a valid result offset.");
        const result = await getCftcPositioning();
        return respond({ ...result, total: result.data.length, data: result.data.slice(offset.data, offset.data + 200) });
      }
      case "positioning/institutional": {
        if (demoEnabled()) return respond({state: "demo", data: []});
        const result = await getSecFilings(params.get("cik") ?? undefined);
        return respond({ ...result, total: result.data.length, data: result.data.slice(0, 100) });
      }
      case "positioning/holdings": {
        if (demoEnabled()) return respond({state: "demo", data: []});
        const cik = params.get("cik") ?? "";
        const accession = params.get("accession") ?? "";
        if (!/^\d{1,10}$/.test(cik) || !/^\d{10}-\d{2}-\d{6}$/.test(accession)) {
          return fail(400, "invalid_filing", "Enter a CIK and accession number.");
        }
        const offset = z.coerce.number().int().min(0).max(100_000).safeParse(params.get("offset") ?? 0);
        if (!offset.success) return fail(400, "invalid_offset", "Use a valid result offset.");
        const result = await getSecFilings(cik);
        const filing = result.data.find(row => row.accession === accession);
        if (!filing) return fail(404, "filing_unavailable", result.message ?? "The specified filing is unavailable.");
        const holdings = await getSecHoldings(filing);
        const ranked = [...holdings.data].sort((left, right) => right.valueUsd - left.valueUsd);
        return respond({ ...holdings, total: ranked.length, data: ranked.slice(offset.data, offset.data + 100) });
      }
      case "providers/health": return respond(demoEnabled() ? demoDashboard().health : [...getProviderHealth(), getCftcHealth()]);
      case "watchlists": return respond(access.mode === "authenticated" ? await listWatchlists(access) : []);
      case "alerts": return respond(access.mode === "authenticated" ? await listAlerts(access) : []);
      case "alerts/rules": return respond(access.mode === "authenticated" ? await listAlertRules(access) : []);
      default: return fail(404, "not_found", "This endpoint is unavailable.");
    }
  } catch {
    return fail(503, "request_failed", "The requested data could not be loaded. Check provider health and configuration.");
  }
}

export async function POST(request: Request, context: Context) {
  const route = (await context.params).path.join("/");
  if (route === "admin/ingest" || route === "admin/backfill") {
    if (!validCronSecret(request.headers.get("authorization"))) return fail(401, "unauthorized_job", "A valid job credential is required.");
    if (!allowRequest("admin:marketpulse", 3)) return fail(429, "rate_limit", "Try again in one minute.");
    const mode = z.enum(["all", "fred", "quotes"]).safeParse(new URL(request.url).searchParams.get("mode") ?? "all");
    if (!mode.success) return fail(400, "invalid_mode", "Choose all, fred, or quotes.");
    try { return respond(await refreshProviders(mode.data, route === "admin/backfill")); }
    catch { return fail(503, "refresh_failed", "The refresh could not complete. Check provider and database configuration."); }
  }
  const access = await getAccess();
  if (access.mode !== "authenticated") return fail(401, "unauthenticated", "Sign in to make changes.");
  if (!sameOrigin(request)) return fail(403, "invalid_origin", "Submit changes from the dashboard.");
  if (!allowRequest(`write:${access.userId}`, 12)) return fail(429, "rate_limit", "Try again in one minute.");
  if (route === "cds/import") {
    if (mediaType(request) !== "text/csv") return fail(415, "unsupported_format", "Upload a DTCC CSV file.");
    const bytes = await limitedBody(request, DTCC_MAX_BYTES);
    if (!bytes) return fail(413, "upload_limit", "Select a CSV file under 4 MB.");
    let parsed: ReturnType<typeof parseDtccCsv>;
    try { parsed = parseDtccCsv(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
    catch { return fail(422, "invalid_report", "The file does not contain the supported DTCC credit derivatives schema."); }
    if (!parsed.rows.length) return fail(422, "empty_report", "No valid credit derivative records were found.");
    try {
      const stored = await storeCdsTransactions(access, parsed.rows);
      return respond({ ...stored, parsed: parsed.rows.length, skipped: parsed.skipped, duplicates: parsed.duplicates }, 201);
    } catch { return fail(503, "import_failed", "The import could not complete. Re-uploading the same file safely skips saved records."); }
  }
  const body = await jsonInput(request);
  try {
    switch (route) {
      case "watchlists": {
        const parsed = z.object({ name: z.string().trim().min(1).max(60), symbols: z.array(symbolSchema).min(1).max(20) }).safeParse(body);
        if (!parsed.success) return fail(400, "invalid_watchlist", "Enter a name and up to 20 ticker symbols.");
        return respond({ id: await saveWatchlist(access, { ...parsed.data, symbols: [...new Set(parsed.data.symbols)] }) }, 201);
      }
      case "alerts/rules": {
        const parsed = z.object({
          name: z.string().trim().min(1).max(120), indicator: z.string().regex(/^[A-Z0-9.-]{1,32}$/), operator: z.enum(["gt", "gte", "lt", "lte"]),
          threshold: z.number().finite(), cooldownMinutes: z.number().int().min(1).max(10_080).optional(),
        }).safeParse(body);
        if (!parsed.success) return fail(400, "invalid_rule", "Enter a valid indicator, comparison, threshold and cooldown.");
        return respond({ id: await saveAlertRule(access, parsed.data) }, 201);
      }
      case "alerts/acknowledge": {
        const parsed = z.object({ id: z.uuid() }).safeParse(body);
        if (!parsed.success) return fail(400, "invalid_alert", "Choose a valid alert.");
        await acknowledgeAlert(access, parsed.data.id);
        return respond({ ok: true });
      }
      default: return fail(404, "not_found", "This endpoint is unavailable.");
    }
  } catch {
    return fail(503, "write_failed", "The requested update was not saved. Check database configuration.");
  }
}
