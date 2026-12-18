import { subDays } from "date-fns";
import { analyzeMarket, calculateCorrelationMatrix, evaluateBacktest, screenPrices } from "@/lib/analytics";
import { listAlerts, listAlertRules, listWatchlists } from "@/lib/db/private";
import { readCdsTransactions } from "@/lib/db/cds";
import type { Access } from "@/lib/db/auth";
import { readStoredMacroSeries, readStoredProviderHealth, readStoredQuotes } from "@/lib/db/market";
import { getAiCompanyFinancials, getCftcHealth, getCftcPositioning, getCompanyFactsHealth, getSecFilings, getSecHealth, isComparableFiveYearCds, resolveDtccLifecycles } from "@/lib/intelligence";
import { FRED_SERIES, fredBasisPointScale, getEconomicCalendar, getMacroSeries, getMarketHistory, getMarketQuotes, getMarketStatus, getNyFedSofr, getProviderHealth, getTreasuryCashBalance, type Observation, type HistoricalPrice, type Quote, type MacroQuery, type MacroResult } from "@/lib/providers/market";
import { demoDashboard } from "./demo";
import { emptyDashboard, type ChartLine, type DashboardData, type Metric } from "./model";
import { aiSymbols, creditIndicators, instrumentNames, macroIndicators, sectorSymbols, watchlist, type Section } from "./navigation";

const riskCodes = ["BAMLH0A0HYM2", "BAMLC0A0CM", "VIXCLS", "NFCI", "WALCL", "WTREGEN", "RRPONTSYD"] as const;
const overviewCodes = [...riskCodes, "BAMLC0A4CBBB", "BAMLH0A3HYC", "DGS10"];
const curveTenors = [["3M", "DGS3MO"], ["6M", "DGS6MO"], ["1Y", "DGS1"], ["2Y", "DGS2"],
  ["5Y", "DGS5"], ["10Y", "DGS10"], ["20Y", "DGS20"], ["30Y", "DGS30"]] as const;
const activeSeries: Partial<Record<Section, readonly string[]>> = {
  overview: overviewCodes, credit: Object.values(FRED_SERIES).filter(({group}) => group === "credit").map(({id}) => id).slice(0, 11),
  volatility: ["VIXCLS", "VXVCLS"], macro: [...new Set([...macroIndicators.map(({code}) => code), ...curveTenors.map(([,code]) => code)])],
  risk: riskCodes, alerts: riskCodes, briefing: overviewCodes,
};
const day = (date: Date) => date.toISOString().slice(0, 10);
type DashboardMacroResult = MacroResult & { storedUnits?: string; storedFrequency?: string };

function quoteMetric(symbol: string, quote?: Quote): Metric {
  return {
    symbol, name: instrumentNames[symbol] ?? symbol, value: quote?.price ?? null,
    change: quote?.changePercent ?? null, unit: "%", format: "price",
    freshness: quote?.freshness.toLowerCase() ?? "Unavailable",
    provider: quote?.provider, asOf: quote?.observedAt, refreshedAt: quote?.retrievedAt,
  };
}

function indexedHistory(history: HistoricalPrice[], start: string) {
  const rows = history.filter(row => row.date >= start);
  const first = rows[0];
  if (!first || first.close <= 0) return [];
  return rows.map(row => ({ date: row.date, value: Number((100 * row.close / first.close).toFixed(3)) }));
}

function maxTimestamp(values: (string | null | undefined)[]) {
  return values.filter((value): value is string => Boolean(value)).sort().at(-1) ?? null;
}

export const demoEnabled = () => process.env.NODE_ENV !== "production" && process.env.ENABLE_DEMO_MODE === "true";

export async function marketQuotes(symbols: readonly string[], access: Access) {
  const result = await getMarketQuotes(symbols);
  const missing = symbols.filter(symbol => !result.authorizationDeniedSymbols?.includes(symbol) && !result.data.some(quote => quote.symbol === symbol));
  if (!missing.length || access.mode !== "authenticated") return result;
  const saved = await readStoredQuotes(missing).catch(() => []);
  if (!saved.length) return result;
  return { ...result, data: [...result.data, ...saved], state: "partial" as const };
}

export async function marketMacroSeries(code: string, access: Access, options: Pick<MacroQuery, "start" | "end" | "limit">): Promise<DashboardMacroResult> {
  const response = await getMacroSeries(code, options);
  if (response.data.length || access.mode !== "authenticated") return response;
  const stored = await readStoredMacroSeries(code, options).catch(() => null);
  if (!stored || (FRED_SERIES[code]?.displayUnit === "bp" && fredBasisPointScale(stored.units) === null)) return response;
  return {
    ...response,
    data: stored.observations, state: "partial", freshness: "STALE", retrievedAt: stored.retrievedAt,
    storedUnits: stored.units ?? undefined, storedFrequency: stored.frequency ?? undefined,
    message: "Current feed unavailable. Showing the most recent authorized stored observations.",
  };
}

export async function getDashboard(section: Section, days: number, access: Access, symbol?: string): Promise<DashboardData> {
  if (demoEnabled()) {
    const symbols = symbol ? [symbol] : section === "rotation" ? sectorSymbols : section === "ai-risk" ? aiSymbols : watchlist;
    return demoDashboard(symbols, days);
  }
  const data = emptyDashboard();
  const now = new Date();
  const start = day(subDays(now, days));
  const analyticsStart = day(subDays(now, 520));
  const selected = access.mode === "authenticated" && section === "overview" ? (await listWatchlists(access).catch(() => []))[0] : undefined;
  const selectedSymbols = selected?.symbols.length ? selected.symbols.slice(0, 20) : watchlist;
  let symbols: readonly string[] = [];
  if (section === "overview" || section === "briefing") symbols = [...new Set([...selectedSymbols, "SPY", "QQQ", "SMH"])];
  if (section === "screener") symbols = symbol ? [symbol] : watchlist;
  if (section === "rotation") symbols = sectorSymbols;
  if (section === "ai-risk") symbols = aiSymbols;

  let historySymbols: readonly string[] = [];
  if (["overview", "risk", "breadth", "correlation", "backtesting"].includes(section)) historySymbols = ["SPY", "QQQ", "RSP", "IWM", "SMH"];
  if (section === "volatility") historySymbols = ["SPY"];
  if (section === "rotation") historySymbols = sectorSymbols;
  if (section === "screener") historySymbols = symbols.slice(0, 8);

  const macroCodes = activeSeries[section] ?? [];
  const [quoteResult, session, macroRows, historyRows, positioning, filings, storedHealth, publicEconomics, companyFinancials] = await Promise.all([
    symbols.length ? marketQuotes(symbols, access) : Promise.resolve(undefined),
    section === "overview" ? getMarketStatus() : Promise.resolve(undefined),
    Promise.all(macroCodes.map(async code => [code, await marketMacroSeries(code, access, { start: analyticsStart })] as const)),
    Promise.all(historySymbols.map(async s => [s, await getMarketHistory(s, { start: analyticsStart, limit: 320 })] as const)),
    ["overview", "briefing", "positioning", "risk"].includes(section) ? getCftcPositioning() : Promise.resolve(undefined),
    section === "positioning" ? getSecFilings() : Promise.resolve(undefined),
    section === "sources" && access.mode === "authenticated" ? readStoredProviderHealth(access.client).catch(() => []) : Promise.resolve([]),
    section === "macro" ? Promise.all([getNyFedSofr(60), getTreasuryCashBalance({ limit: 60 })]) : Promise.resolve([]),
    section === "ai-risk" ? getAiCompanyFinancials() : Promise.resolve(undefined),
  ]);

  const macroResults = Object.fromEntries(macroRows);
  const histories = Object.fromEntries(historyRows.map(([s, result]) => [s, result.data]));
  const macro = Object.fromEntries(macroRows.map(([code, result]) => [code, result.data]));
  const prices = Object.fromEntries(Object.entries(histories).map(([s, rows]) => {
    const adjusted = rows.every(row => row.adjustedClose !== null);
    return [s, rows.map(row => ({ date: row.date, value: adjusted ? row.adjustedClose! : row.close }))];
  }));
  const positionHistory = positioning?.data.flatMap(row => (
    row.code === "13874A" && row.category === "Leveraged money"
      ? [{ date: row.observationDate, publicationDate: row.publicationDate ?? undefined, value: row.netPercent }]
      : []
  ));
  const analysis = analyzeMarket({
    macro, prices, positioning: positionHistory,
    spreadUnits: Object.fromEntries(macroRows.flatMap(([code, result]) => (
      FRED_SERIES[code]?.displayUnit === "bp" ? [[code, fredBasisPointScale(result.storedUnits ?? result.series?.units) === 1 ? "bp" : "percent"]] : []
    ))),
  });
  const macroMetric = (code: string, symbol = code): Metric => {
    const result = macroResults[code];
    const series = result?.series ?? FRED_SERIES[code];
    const current = result?.data.at(-1);
    const prior = result?.data.at(-2);
    const scale = series?.displayUnit === "bp" ? fredBasisPointScale(result?.storedUnits ?? result?.series?.units) : 1;
    const yieldChange = series?.displayUnit === "%" && (series.group === "rates" || series.group === "credit");
    const value = current && scale !== null ? current.value * scale : null;
    return {
      symbol, name: series?.label ?? code, value,
      change: current && prior && scale !== null ? (current.value - prior.value) * (yieldChange ? 100 : scale) : null,
      unit: series?.displayUnit || undefined,
      format: yieldChange ? "percent" : undefined,
      freshness: value === null ? "Unavailable" : (result?.freshness ?? "DAILY").toLowerCase(),
      provider: "FRED", asOf: current?.date, refreshedAt: result?.retrievedAt, risingIsAdverse: true,
    };
  };

  const quotes = new Map(quoteResult?.data.map(quote => [quote.symbol, quote]));
  const overviewQuotes = section === "overview" ? selectedSymbols : symbols;
  data.quotes = overviewQuotes.map(s => quoteMetric(s, quotes.get(s)));
  data.metrics = ["overview", "briefing"].includes(section) ? [
    ...["SPY", "QQQ", "SMH"].map(s => quoteMetric(s, quotes.get(s))),
    macroMetric("VIXCLS", "VIX"), macroMetric("BAMLH0A0HYM2", "US HY OAS"), macroMetric("DGS10", "US 10Y"),
  ] : [];
  data.credit = (section === "credit" ? macroCodes.map(code => ({code})) : creditIndicators).map(({code}) => macroMetric(code));
  data.macro = macroIndicators.map(({code}) => macroMetric(code));
  for (const result of publicEconomics) {
    const latest = result.data.at(-1);
    const previous = result.data.at(-2);
    const isRate = result.series.unit === "%";
    data.macro.push({
      symbol: result.series.id, name: result.series.label, unit: result.series.unit,
      value: latest?.value ?? null, change: latest && previous ? (latest.value - previous.value) * (isRate ? 100 : 1) : null,
      format: isRate ? "percent" : undefined,
      provider: result.series.provider, freshness: result.freshness.toLowerCase(), asOf: latest?.date, refreshedAt: result.retrievedAt,
    });
    if (latest && result.series.notice && result.series.termsUrl) {
      data.notices = [...(data.notices ?? []), {text: result.series.notice, url: result.series.termsUrl}];
    }
  }
  if (section === "macro") {
    const curveDates = [...new Set(curveTenors.flatMap(([, code]) => macro[code]?.map(point => point.date) ?? []))].sort();
    const observation = curveDates.at(-1);
    const prior = curveDates.filter(date => date <= start).at(-1);
    data.yieldCurve = {
      observationLabel: observation ?? "Latest",
      priorLabel: prior ?? "Prior",
      points: curveTenors.map(([tenor, code]) => ({
        tenor,
        latest: macro[code]?.find(point => point.date === observation)?.value ?? null,
        prior: prior === observation ? null : macro[code]?.find(point => point.date === prior)?.value ?? null,
      })),
    };
  }
  data.risk = {
    ...analysis.risk, version: analysis.risk.methodologyVersion,
    components: analysis.risk.components.map(({label, score, weight, contribution}) => ({label, score, weight, contribution})),
  };
  data.marketStatus = session?.data ? (session.data.isOpen ? "Open" : "Closed") : "Unknown";
  data.monitorMarketSession = section === "overview" && Boolean(process.env.FINNHUB_API_KEY?.trim());
  data.fetchedAt = maxTimestamp([
    ...[...quotes.values()].map(quote => quote.retrievedAt), ...macroRows.map(([,result]) => result.retrievedAt),
    ...historyRows.map(([,result]) => result.data.at(-1)?.retrievedAt), ...publicEconomics.map(result => result.retrievedAt),
  ]);
  data.charts.equity = ["SPY", "QQQ"].map((s, index): ChartLine => ({
    name: s, color: index ? "teal" : "blue", points: indexedHistory(histories[s] ?? [], start),
  }));
  data.charts.credit = analysis.credit.filter(row => row.code === "BAMLH0A0HYM2" || row.code === "BAMLC0A0CM")
    .map((row, index) => ({name: row.label, color: index ? "teal" : "blue", points: row.points.filter(point => point.date >= start)}));
  data.charts.macro = analysis.liquidity.points.length
    ? [{ name: "Net liquidity proxy ($bn)", color: "teal", points: analysis.liquidity.points.filter(point => point.date >= start) }]
    : [{ name: "US 10Y Treasury (%)", color: "blue", points: (macro.DGS10 ?? []).filter(point => point.date >= start) }];
  data.charts.volatility = ["VIXCLS", "VXVCLS"].map((code, index) => ({
    name: index ? "VIX3M" : "VIX", color: index ? "teal" : "blue", points: (macro[code] ?? []).filter(point => point.date >= start),
  }));
  data.signals = analysis.alerts.filter(alert => {
    const code = alert.id.startsWith("vix") ? "VIXCLS" : alert.id.startsWith("ig") ? "BAMLC0A0CM" : "BAMLH0A0HYM2";
    return macroResults[code]?.freshness !== "STALE";
  }).map(alert => ({
    title: alert.title, detail: `${alert.current} ${alert.unit} on ${alert.observedAt}. ${alert.explanation}`,
    severity: alert.severity,
  }));
  const checkHealth = new Map(storedHealth.map(row => [row.provider, row]));
  for (const row of [...getProviderHealth(), getCftcHealth(), getSecHealth(), getCompanyFactsHealth()]) {
    const prior = checkHealth.get(row.provider);
    checkHealth.set(row.provider, prior && row.state === "idle" ? prior : row);
  }
  data.health = [...checkHealth.values()].map(provider => ({
    provider: provider.provider, state: provider.state,
    detail: provider.message ?? `${provider.requestCount} requests · ${provider.failedRequests} failed${provider.remainingMinuteBudget === null ? "" : ` · ${provider.remainingMinuteBudget} process requests available this minute`}`,
    lastSuccessAt: provider.lastSuccess ?? undefined,
  }));
  data.notes = [quoteResult?.message, section === "positioning" ? positioning?.message : undefined, filings?.message, companyFinancials?.message]
    .filter((message): message is string => Boolean(message));

  if (section === "breadth") data.tables.push({
    title: "ETF breadth proxies", description: "Ratios use unadjusted closes where adjusted prices are unavailable. ETF ratios do not measure constituent breadth.",
    columns: ["Ratio", "Date", "Latest", "5 sessions (%)", "20 sessions (%)"],
    rows: analysis.breadth.map(row => [row.symbol, row.latest?.date ?? null, row.latest?.value ?? null, row.return5d, row.return20d]),
  });
  if (section === "volatility") data.tables.push({
    title: "Realised volatility", description: "Annualised from available SPY daily closes. VIX and VIX3M are spot indices.",
    columns: ["Window", "Annualised volatility (%)"], rows: [
      ["10 sessions", analysis.volatility.realized10d], ["20 sessions", analysis.volatility.realized20d], ["60 sessions", analysis.volatility.realized60d],
    ],
  });
  if (section === "screener" || section === "rotation") data.tables.push({
    title: section === "rotation" ? "Relative performance by sector ETF" : "Technical snapshot",
    description: "Daily history may be limited by source entitlement. Returns use available raw closes.",
    columns: ["Ticker", "Close date", "Close", "5 sessions (%)", "20 sessions (%)", "50-day average", "200-day average"],
    rows: screenPrices(prices).map(row => [row.symbol, row.date, row.close, row.return5d, row.return20d, row.sma50, row.sma200]),
  });
  if (section === "correlation") {
    const matrix = calculateCorrelationMatrix(prices);
    data.tables.push({
      title: "Daily return correlations", description: "Pearson coefficients use paired dates and require at least 20 returns in a 60-session window.",
      columns: ["Symbol", ...matrix.symbols],
      rows: matrix.symbols.map((s, index) => [s, ...matrix.matrix[index].map(cell => cell.coefficient)]),
    });
  }
  if (section === "positioning") {
    data.filings = (filings?.data ?? []).filter(row => row.form === "13F-HR").slice(0, 40);
    const latest = new Map<string, NonNullable<typeof positioning>["data"][number]>();
    for (const row of positioning?.data ?? []) {
      const key = row.code + "/" + row.category;
      if (!latest.has(key)) latest.set(key, row);
    }
    data.tables.push({
      title: "CFTC futures positioning", description: "Weekly report dates and release dates are shown separately. Futures positioning can reflect hedges and basis trades.",
      columns: ["Contract", "Category", "Observation date", "Publication date", "Net", "% of open interest", "1W change", "52W percentile"],
      rows: [...latest.values()].map(row => [row.contract, row.category, row.observationDate, row.publicationDate, row.net, row.netPercent, row.change1w, row.percentile52w]),
    }, {
      title: "Recent SEC filings", description: "Reporting periods and filing dates differ. Filed positions can be delayed or incomplete.",
      columns: ["Institution", "Form", "Period end", "Filed", "Accession"],
      rows: (filings?.data ?? []).slice(0, 35).map(row => [row.manager, row.form, row.reportDate, row.filedAt, row.accession]),
    });
  }
  if (section === "ai-risk") {
    const toMillions = (value: number | null | undefined) => value == null ? null : value / 1_000_000;
    const companies = companyFinancials?.data ?? [];
    data.tables.push({
      title: "SEC balance sheet",
      description: "Latest comparable USD balances by issuer. The debt basis describes the reported concepts included in each total.",
      columns: ["Ticker", "Period end", "Filed", "Cash ($m)", "Debt ($m)", "Net debt ($m)", "Debt basis"],
      rows: companies.map(({symbol, balance}) => [
        symbol, balance?.periodEnd ?? null, balance?.filedAt ?? null, toMillions(balance?.cashUsd),
        toMillions(balance?.debtUsd), toMillions(balance?.netDebtUsd), balance?.debtBasis ?? null,
      ]),
    }, {
      title: "SEC annual cash flow and revenue",
      description: "Free cash flow is operating cash flow less reported capital expenditures for the same period and filing.",
      columns: ["Ticker", "Year end", "Filed", "Revenue ($m)", "Operating cash flow ($m)", "Capex ($m)", "Free cash flow ($m)"],
      rows: companies.map(({symbol, annual}) => [
        symbol, annual?.periodEnd ?? null, annual?.filedAt ?? null, toMillions(annual?.revenueUsd),
        toMillions(annual?.operatingCashFlowUsd), toMillions(annual?.capexUsd), toMillions(annual?.freeCashFlowUsd),
      ]),
    });
  }
  if (section === "calendar") {
    const releases = await getEconomicCalendar();
    if (releases.message) data.notes.push(releases.message);
    data.tables.push({
      title: "FRED release schedule",
      description: "Dates are published by the source. Times and consensus estimates are unavailable in this feed.",
      columns: ["Date", "Release", "Provider"],
      rows: releases.data.map(release => [release.date, release.name, release.provider]),
    });
  }
  if (section === "cds" && access.mode === "authenticated") {
    const rows = await readCdsTransactions(access, { limit: 1000 }).catch(() => []);
    const active = resolveDtccLifecycles(rows).filter(item =>
      item.state === "active" && item.latest.referenceEntity && isComparableFiveYearCds(item.latest, {
        currency: "USD", seniority: "SNRFOR", restructuring: "XR14",
      }),
    );
    if (active.length) data.tables.push({
      title: "Comparable five-year USD CDS",
      description: "Active senior unsecured contracts with the XR14 restructuring convention, a reported reference identifier and an explicit spread. Maturity tolerance is six months.",
      columns: ["Reference entity", "Reference ID", "Spread (bp)", "Executed", "Maturity", "Method"],
      rows: active.map(({latest: row}) => [row.referenceEntity, row.referenceId, row.spreadBps, row.executionAt, row.maturityDate, row.spreadMethodology]),
    });
    if (rows.length) data.tables.push({
      title: "Imported DTCC reports",
      description: "Most recent 100 raw events from privately uploaded files. Raw reported price and coupon remain distinct from the observed market spread.",
      columns: ["Dissemination ID", "Action", "Entity", "Executed", "Price notation", "Raw price", "Observed spread (bp)"],
      rows: rows.slice(0, 100).map(row => [row.disseminationId, row.action, row.referenceEntity, row.executionAt, row.priceNotation, row.reportedPrice, row.spreadBps]),
    });
  }
  if (section === "alerts" && access.mode === "authenticated") {
    const [alerts, rules] = await Promise.all([listAlerts(access).catch(() => []), listAlertRules(access).catch(() => [])]);
    data.tables.push(
      { title: "Alert inbox", columns: ["Title", "Severity", "Observed", "Triggered", "Acknowledged"], rows: alerts.map(a => [a.title, a.severity, a.observedAt, a.triggeredAt, a.acknowledgedAt]) },
      { title: "Saved rules", columns: ["Name", "Indicator", "Operator", "Threshold", "Status"], rows: rules.map(a => [a.name, a.indicator, a.operator, a.threshold, a.enabled ? "Enabled" : "Disabled"]) },
    );
  }
  if (section === "backtesting") {
    const source = await getMacroSeries("VIXCLS", { start: analyticsStart, limit: 360, initialRelease: true });
    const dated = source.data.filter((point): point is Observation & {publicationDate: string} => Boolean(point.publicationDate));
    const signals = dated.slice(1).flatMap((point, index) => (
      point.value > 25 && dated[index].value <= 25 ? [{
        id: `VIX-${point.date}`, observedAt: point.date,
        availableAt: point.publicationDate < dated[index].publicationDate ? dated[index].publicationDate : point.publicationDate,
      }] : []
    ));
    data.tables.push({
      title: "VIX threshold evaluation",
      description: "VIX crossings above 25 with known initial release dates. Entry is the first observed benchmark close after both inputs were published. The event study uses adjusted closes when the complete window supports them, otherwise raw closes.",
      columns: ["Benchmark", "Sessions", "Sample", "Mean return (%)", "Mean drawdown (%)", "Stress-event rate (%)"],
      rows: ["SPY", "QQQ"].flatMap(s => evaluateBacktest(signals, prices[s] ?? []).summary.map(row => [
        s, row.sessions, row.sampleSize, row.averageReturnPct, row.averageMaxDrawdownPct, row.precision === null ? null : 100 * row.precision,
      ])),
    });
  }
  return data;
}
