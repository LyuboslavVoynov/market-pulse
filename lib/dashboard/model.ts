export type ChartPoint = { date: string; value: number };
export type ChartLine = { name: string; color: string; points: ChartPoint[] };
export type SummaryTrend = { lines: ChartLine[]; source: string; note?: string };
export type MarketSummaryData = {
  liquidity?: import("./conditions").Reading;
  volatilitySignal?: import("./conditions").Reading;
  regime?: ReturnType<typeof import("./regime").marketRegime>;
  checks?: import("./divergences").Check[];
  instruments: Metric[];
  credit: SummaryTrend;
  positioning: SummaryTrend;
  volatility: SummaryTrend;
  macro: SummaryTrend;
  breadth: SummaryTrend;
};
export type Metric = {
  symbol: string; name: string; value: number | null; change: number | null; unit?: string;
  freshness: string; provider?: string; asOf?: string; refreshedAt?: string;
  risingIsAdverse?: boolean; format?: "price" | "percent";
};

export type DashboardRisk = {
  score: number | null; regime: string; coverage: number; confidence: string;
  change?: number | null; asOf?: string; version: string;
  components: { label: string; score: number | null; weight: number; contribution: number | null }[];
};
export type HealthRow = { provider: string; state: string; detail: string; lastSuccessAt?: string };
export type ResultTable = { title: string; description?: string; columns: string[]; rows: (string | number | null)[][] };
export type FilingSummary = { manager: string; cik: string; accession: string; reportDate: string | null; filedAt: string };
export type DashboardData = {
  demo: boolean;
  fetchedAt: string | null;
  marketStatus: "Open" | "Closed" | "Unknown";
  metrics: Metric[];
  quotes: Metric[];
  credit: Metric[];
  macro: Metric[];
  risk: DashboardRisk;
  charts: { equity: ChartLine[]; credit: ChartLine[]; macro: ChartLine[]; volatility: ChartLine[] };
  health: HealthRow[];
  signals: { title: string; detail: string; severity: string }[];
  tables: ResultTable[];
  notes: string[];
  notices?: { text: string; url: string }[];
  yieldCurve?: { points: { tenor: string; latest: number | null; prior: number | null }[]; observationLabel: string; priorLabel: string };
  filings?: FilingSummary[];
  monitorMarketSession: boolean;
};

export function emptyDashboard(): DashboardData {
  return {
    demo: false, fetchedAt: null, marketStatus: "Unknown", metrics: [], quotes: [], credit: [], macro: [],
    risk: { score: null, regime: "Unavailable", coverage: 0, confidence: "Unavailable", components: [], version: "1" },
    charts: { equity: [], credit: [], macro: [], volatility: [] }, health: [], signals: [], tables: [], notes: [], monitorMarketSession: false,
  };
}
export const deskThemeCookie = "marketpulse_theme";
export type DeskTheme = "slate" | "light";
