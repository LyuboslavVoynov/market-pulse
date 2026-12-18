import { creditIndicators, instrumentNames, macroIndicators, watchlist } from "./navigation";
import { emptyDashboard, type DashboardData, type Metric } from "./model";

const day = "2026-12-17";
const time = "2026-12-17T15:42:00Z";
const equityValues: Readonly<Record<string, readonly [number, number]>> = {
  SPY: [546.82, -.48], QQQ: [478.31, -.81], SMH: [244.16, -1.24], IWM: [214.21, -.92],
  RSP: [174.70, -.66], HYG: [77.56, -.33], LQD: [106.91, -.17], TLT: [91.48, .29],
};
const components = [
  { label: "Credit", score: 77, weight: 30, contribution: 23.1 },
  { label: "Volatility", score: 75, weight: 20, contribution: 15 },
  { label: "Market breadth", score: 53, weight: 15, contribution: 7.95 },
  { label: "Liquidity", score: 55, weight: 20, contribution: 11 },
  { label: "Positioning", score: 33, weight: 15, contribution: 4.95 },
];

function points(values: number[], skip = 0) {
  return values.map((value, index) => ({
    date: new Date(Date.parse(day) - (values.length - index - 1 + skip) * 86_400_000).toISOString().slice(0, 10),
    value,
  }));
}

export function demoDashboard(symbols: readonly string[] = watchlist, days = 31): DashboardData {
  const fields = { provider: "Illustrative fixture", asOf: day, refreshedAt: time };
  const equity = (symbol: string): Metric => ({
    symbol, name: instrumentNames[symbol] ?? symbol, value: equityValues[symbol]?.[0] ?? null,
    change: equityValues[symbol]?.[1] ?? null, freshness: equityValues[symbol] ? "Sample delayed" : "Unavailable",
    unit: "%", format: "price", ...fields,
  });
  const credit = creditIndicators.map((indicator, index) => ({
    symbol: indicator.code, name: indicator.name, unit: indicator.unit, value: [332, 103, 117, 756][index],
    change: [12, 4, 5, -3][index], freshness: "Sample daily", risingIsAdverse: true, ...fields,
  }));
  const macro = macroIndicators.map((indicator, index): Metric => ({
    symbol: indicator.code, name: indicator.name, unit: indicator.unit,
    value: [4.02, 4.28, 4.68, 26, 4.1, 6510000, 787000, 18.6, 3140000][index],
    change: null, freshness: "Sample daily", ...fields,
  }));
  const data: DashboardData = {
    ...emptyDashboard(), demo: true, fetchedAt: time, marketStatus: "Open", quotes: symbols.map(equity),
    metrics: [equity("SPY"), equity("QQQ"), equity("SMH"), {
      symbol: "VIX", name: "Cboe Volatility Index", value: 19.42, change: 1.36, freshness: "Sample daily", risingIsAdverse: true, ...fields,
    }, { ...credit[0], symbol: "US HY OAS" }, { ...macro[1], symbol: "US 10Y", change: 4, unit: "%", format: "percent" }],
    credit, macro,
    risk: { score: 62, regime: "Caution", coverage: 88, confidence: "Moderate", change: 7, asOf: time, components, version: "Sample" },
    charts: {
      equity: [
        { name: "SPY", color: "blue", points: points([100, 100.17, 100.12, 100.29, 100.04, 99.97, 100.08, 99.76, 99.71, 99.84, 99.47, 99.59, 99.50, 99.71, 99.63, 99.52]) },
        { name: "QQQ", color: "teal", points: points([100, 99.97, 100.02, 100.11, 99.92, 99.8, 99.87, 99.57, 99.6, 99.39, 99.48, 99.21, 99.13, 99.31, 99.27, 99.19]) },
      ],
      credit: [{ name: "High yield OAS", color: "blue", points: points([303, 311, 306, 315, 309, 320, 332]) }],
      macro: [{ name: "US 10Y Treasury", color: "teal", points: points([4.11, 4.17, 4.16, 4.24, 4.27, 4.24, 4.28]) }],
      volatility: [{ name: "VIX", color: "blue", points: points([15.8, 16.1, 15.9, 17.2, 16.4, 18.06, 19.42]) }],
    },
    signals: [{ title: "High-yield spreads widened", detail: "The sample shows a 12 bp move in US high-yield OAS.", severity: "Caution" }],
    health: [{ provider: "Demo fixture", state: "Sample", detail: "Local illustrative data. Provider requests are disabled in demo mode." }],
  };
  const cutoff = new Date(Date.parse(day) - days * 86_400_000).toISOString().slice(0, 10);
  for (const lines of Object.values(data.charts)) {
    for (const line of lines) line.points = line.points.filter(point => point.date >= cutoff);
  }
  return data;
}
