"use client";

import { useQuery } from "@tanstack/react-query";
import { Info, RefreshCw } from "lucide-react";
import Link from "next/link";
import { marketRanges, type Section } from "@/lib/dashboard/navigation";
import { emptyDashboard, type DashboardData, type Metric } from "@/lib/dashboard/model";
import type { MarketStatus, Quote } from "@/lib/providers/types";
import { AlertRulePanel, CdsImportPanel, requestJson, SettingsPanel } from "./controls";
import { Change, Empty, MetricStrip, MetricTable, NumericTable, Panel, RiskPanel, SignalList } from "./desk-panels";
import { MarketChart } from "./market-chart";
import { SecHoldingsPanel } from "./sec-holdings";
import { RefreshTime, useDesk } from "./trading-shell";
import { YieldCurve } from "./yield-curve";

const descriptions: Record<Section, string> = {
  overview: "US equities, credit and market risk",
  credit: "US corporate option-adjusted spreads and spread momentum",
  cds: "Public credit derivative transactions and pricing coverage",
  positioning: "CFTC futures positioning and institutional SEC filings",
  volatility: "Volatility indices and realised market volatility",
  macro: "Treasury yields, interest rates and Federal Reserve liquidity",
  breadth: "Equal-weight, small-cap and sector ETF breadth proxies",
  rotation: "US sector ETF performance and relative strength",
  "ai-risk": "Semiconductors, hyperscalers and infrastructure providers",
  screener: "Instrument quotes and daily price indicators",
  correlation: "Paired return correlations across market benchmarks",
  risk: "Composite risk components, coverage and confidence",
  backtesting: "Publication-aware historical signal evaluation",
  calendar: "Economic release dates from the source calendar",
  alerts: "Market signals, threshold rules and alert history",
  briefing: "A market snapshot assembled from available observations",
  sources: "Provider availability, request budgets and data provenance",
  settings: "Display preferences and private watchlists",
};

const historicalMsg = "Configure a supported daily history provider. Intraday snapshots cannot fill a daily history gap.";
const macroMsg = "Connect FRED and check series coverage under Data Sources & Health.";
const noCds = "Market spread unavailable — insufficient pricing information.";
const quoteMsg = "Connect Alpaca or Finnhub to load quotes for the watchlist.";

export function Desk({ section, title, symbol }: { section: Section; title: string; symbol?: string }) {
  const { range, setRange, demo } = useDesk();
  const days = marketRanges.find(item => item.label === range)?.days ?? 31;
  const query = useQuery({
    queryKey: ["dashboard", section, days, symbol],
    enabled: section !== "settings",
    queryFn: () => requestJson<DashboardData>(`/api/dashboard?section=${section}&days=${days}${symbol ? `&symbol=${encodeURIComponent(symbol)}` : ""}`),
  });
  const loaded = query.data;
  const sessionQuery = useQuery({
    queryKey: ["market-session"],
    enabled: section === "overview" && Boolean(loaded?.monitorMarketSession) && !demo,
    queryFn: () => requestJson<{ data: MarketStatus | null }>("/api/market/status"),
    refetchInterval: 60_000,
  });
  const marketStatus = sessionQuery.isError ? "Unknown"
    : sessionQuery.data ? (sessionQuery.data.data ? (sessionQuery.data.data.isOpen ? "Open" : "Closed") : "Unknown")
    : loaded?.marketStatus ?? "Unknown";
  const refreshSymbols = [...new Set([...(loaded?.quotes.map(item => item.symbol) ?? []), "SPY", "QQQ", "SMH"])];
  const quotePoll = useQuery({
    queryKey: ["quotes", ...refreshSymbols],
    enabled: section === "overview" && marketStatus === "Open" && !demo,
    queryFn: () => requestJson<{ data: Quote[]; authorizationDeniedSymbols?: string[] }>(`/api/market/quotes?symbols=${refreshSymbols.join(",")}`),
    refetchInterval: 60_000,
  });
  const data = loaded ?? emptyDashboard();
  const replacements = new Map((quotePoll.data?.data ?? []).map(quote => [quote.symbol, quote]));
  const denied = new Set(quotePoll.data?.authorizationDeniedSymbols);
  function refreshMetric(metric: Metric): Metric {
    if (metric.format === "price" && denied.has(metric.symbol) && (!metric.refreshedAt || Date.parse(metric.refreshedAt) <= quotePoll.dataUpdatedAt)) {
      return { ...metric, value: null, change: null, freshness: "Unavailable", asOf: undefined, refreshedAt: undefined };
    }
    const quote = replacements.get(metric.symbol);
    if (!quote || metric.format !== "price" || (metric.asOf && metric.asOf > quote.observedAt)
      || (metric.asOf === quote.observedAt && metric.refreshedAt && metric.refreshedAt > quote.retrievedAt)) return metric;
    return {
      ...metric, value: quote.price, change: quote.changePercent, asOf: quote.observedAt,
      refreshedAt: quote.retrievedAt, freshness: quote.freshness.toLowerCase(), provider: quote.provider,
    };
  }
  const refreshed = [data.fetchedAt, ...[...replacements.values()].map(quote => quote.retrievedAt)].filter((value): value is string => Boolean(value)).sort().at(-1) ?? null;
  const marketState = marketStatus === "Unknown" ? "US session unknown" : `US session ${marketStatus.toLowerCase()}`;
  const rangeEnabled = ["overview", "credit", "volatility", "macro"].includes(section);

  return <main className="main" id="main">
    <div className="heading">
      <div><h1>{title}</h1><p>{descriptions[section]}{symbol ? ` · ${symbol}` : ""}</p></div>
      <div className="head-controls">
        {section === "overview" && <span className={`market ${marketStatus.toLowerCase()}`}><span className="dot" />{marketState}{demo && " · sample"}</span>}
        {rangeEnabled && <div className="range" role="group" aria-label="Chart date range">{marketRanges.map(option => (
          <button type="button" key={option.label} className={range === option.label ? "selected" : ""} aria-pressed={range === option.label} onClick={() => setRange(option.label)}>{option.label}</button>
        ))}</div>}
        {section !== "settings" && <button className="tool-button" type="button" aria-label="Refresh data" disabled={query.isFetching} onClick={() => query.refetch()}>
          <RefreshCw size={14} />
        </button>}
      </div>
    </div>
    {query.isError && <div className="notice" role="alert"><Info size={14} />{query.error.message}</div>}
    {query.isPending && section !== "settings" && <p className="notice" role="status">Loading observations…</p>}
    {!demo && loaded && data.notes.map((note, index) => <div className="notice" key={index}><Info size={14} />{note}</div>)}
    {!demo && loaded && section === "overview" && !data.fetchedAt && <div className="notice">
      <Info size={14} /><p>Market observations are unavailable. Check <Link href="/sources">Data Sources &amp; Health</Link> for provider setup and coverage.</p>
    </div>}
    {section === "overview" ? <>
      <MetricStrip metrics={data.metrics.map(refreshMetric)} />
      <div className="upper">
        <MarketChart title="US equity performance" measurement="Daily closes indexed to 100" lines={data.charts.equity} empty={historicalMsg} />
        <RiskPanel risk={data.risk} />
      </div>
      <div className="lower">
        <MetricTable title="Core watchlist" meta="US equities & ETFs" metrics={data.quotes.map(refreshMetric)} empty={quoteMsg} showSymbol />
        <MetricTable title="Credit monitor" meta="Spreads in basis points" metrics={data.credit} empty={macroMsg} />
      </div>
    </> : <div className="panel-stack">
      {section === "credit" && <>
        <MarketChart title="US corporate spreads" measurement="Option-adjusted spread · bp" lines={data.charts.credit} empty={macroMsg} />
        <MetricTable title="Credit spread history" metrics={data.credit} empty={macroMsg} />
      </>}
      {section === "macro" && <>
        {data.yieldCurve && <YieldCurve {...data.yieldCurve} />}
        <MarketChart title="Macro history" measurement="Treasury yield or unofficial liquidity proxy" lines={data.charts.macro} empty={macroMsg} />
        <MetricTable title="Rates and liquidity" metrics={data.macro} empty={macroMsg} />
        <p className="description">The unofficial liquidity proxy subtracts the Treasury General Account and overnight reverse repo from Federal Reserve assets after unit alignment.</p>
      </>}
      {section === "volatility" && <MarketChart title="Volatility history" measurement="Spot index levels" lines={data.charts.volatility} empty={macroMsg} />}
      {section === "risk" && <>
        <RiskPanel risk={data.risk} />
        <Panel title="Methodology" meta={data.risk.version}><div className="panel-body description">
          Historical percentiles combine credit stress (30%), volatility (20%), macro and liquidity (20%), breadth (15%) and positioning (15%).
          Coverage below the configured minimum keeps the score unavailable. Higher scores indicate higher measured stress.
        </div></Panel>
      </>}
      {section === "rotation" && <Panel title="Sector performance" meta="Latest observed quote change"><div className="panel-body sector-grid">
        {data.quotes.map(quote => <div key={quote.symbol} className={`sector${quote.change === null ? "" : quote.change < 0 ? " down" : " up"}`}>
          <strong>{quote.symbol}</strong><span>{quote.name}</span><Change metric={quote} />
        </div>)}
      </div></Panel>}
      {section === "cds" && <>
        <CdsImportPanel />
        {!data.tables[0]?.rows.length && <Panel title="Qualifying CDS observations"><Empty>{noCds}</Empty></Panel>}
      </>}
      {section === "ai-risk" && <>
        <MetricTable title="AI infrastructure equities" metrics={data.quotes} empty={quoteMsg} showSymbol />
        <Panel title="AI credit coverage"><Empty>{noCds}</Empty></Panel>
      </>}
      {section === "screener" && <MetricTable title="Instrument quotes" metrics={data.quotes} empty={quoteMsg} showSymbol />}
      {section === "positioning" && <SecHoldingsPanel filings={data.filings ?? []} />}
      {section === "alerts" && <><SignalList signals={data.signals} /><AlertRulePanel /></>}
      {section === "briefing" && <>
        <MetricStrip metrics={data.metrics} />
        <SignalList title="Briefing observations" signals={data.signals} />
        <MetricTable title="Credit conditions" metrics={data.credit} empty={macroMsg} />
        <RiskPanel risk={data.risk} />
      </>}
      {section === "calendar" && !data.tables.length && <Panel title="Economic releases"><Empty>{macroMsg}</Empty></Panel>}
      {section === "sources" && <Panel title="Data provider health">
        {data.health.length ? <ul className="provider-list">{data.health.map(provider => (
          <li className="provider-row" key={provider.provider}>
            <strong>{provider.provider}</strong><span className="status-text"><span className="dot" />{provider.state}</span>
            <span className="description">{provider.detail}{provider.lastSuccessAt && <> · Last success <time dateTime={provider.lastSuccessAt}>{provider.lastSuccessAt}</time></>}</span>
          </li>
        ))}</ul> : <Empty>Provider health is unavailable.</Empty>}
      </Panel>}
      {section === "settings" && <SettingsPanel />}
      {data.tables.map(table => <NumericTable data={table} key={table.title} />)}
    </div>}
    <footer className="footer"><span>Market monitoring for informational use. Indicators do not guarantee future performance.</span><RefreshTime time={refreshed} /></footer>
    <p className="source-notice">This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.</p>
    {data.notices?.map(notice => <p key={notice.url} className="source-notice">{notice.text} <a className="credit-link" href={notice.url}>Source terms</a></p>)}
  </main>;
}
