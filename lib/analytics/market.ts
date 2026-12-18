import { buildLiquidityProxy, creditSnapshot } from "./credit";
import type { SpreadUnit } from "./credit";
import { calculateRisk } from "./risk";
import type { RiskInputs, RiskSettings } from "./risk";
import {
  calendarDate,
  changeOver,
  movingAverage,
  percentile,
  realizedVolatility,
  relativeStrength,
  roundMetric,
  visibleSeries,
} from "./series";
import type { DataOptions, SeriesMap, SeriesPoint } from "./series";

export const BREADTH_PAIRS = [
  ["QQQ", "SPY"],
  ["RSP", "SPY"],
  ["IWM", "SPY"],
  ["SMH", "SPY"],
  ["XLK", "SPY"],
  ["XLF", "SPY"],
  ["KRE", "SPY"],
  ["XLY", "XLP"],
  ["HYG", "LQD"],
  ["HYG", "SHY"],
  ["LQD", "IEF"],
  ["GLD", "SPY"],
] as const;

const SECTOR_ETFS = [
  "XLK",
  "XLF",
  "XLE",
  "XLI",
  "XLY",
  "XLP",
  "XLV",
  "XLU",
  "XLB",
  "XLC",
  "XLRE",
] as const;

export function screenPrices(prices: SeriesMap, options: DataOptions = {}) {
  return Object.keys(prices)
    .sort()
    .map((symbol) => {
      const points = visibleSeries(prices[symbol], options);
      const latest = points.at(-1);
      const sma20 = movingAverage(points, 20);
      const sma50 = movingAverage(points, 50);
      const sma200 = movingAverage(points, 200);
      return {
        symbol,
        date: latest?.date ?? null,
        close: latest?.value ?? null,
        return1d: changeOver(points, 1, true),
        return5d: changeOver(points, 5, true),
        return20d: changeOver(points, 20, true),
        return60d: changeOver(points, 60, true),
        sma20,
        sma50,
        sma200,
        above20d: latest && sma20 !== null ? latest.value > sma20 : null,
        above50d: latest && sma50 !== null ? latest.value > sma50 : null,
        above200d: latest && sma200 !== null ? latest.value > sma200 : null,
        realizedVolatility20d: realizedVolatility(points, 20),
      };
    });
}

export function calculateCorrelationMatrix(
  prices: SeriesMap,
  options: DataOptions & { minReturns?: number; window?: number } = {},
) {
  const minReturns = options.minReturns ?? 20;
  const window = options.window ?? 60;
  const symbols = Object.keys(prices).sort();
  const histories = new Map(
    symbols.map((symbol) => [symbol, visibleSeries(prices[symbol], options)]),
  );
  const pearson = (
    left: readonly SeriesPoint[],
    right: readonly SeriesPoint[],
  ) => {
    const rightByDate = new Map(
      right.map((point) => [point.date, point.value]),
    );
    const paired = left
      .flatMap((point) => {
        const rightValue = rightByDate.get(point.date);
        return point.value > 0 && rightValue !== undefined && rightValue > 0
          ? [[point.value, rightValue]]
          : [];
      })
      .slice(-window - 1);
    const returns = paired
      .slice(1)
      .map(([x, y], index) => [
        Math.log(x / paired[index][0]),
        Math.log(y / paired[index][1]),
      ]);
    const count = returns.length;
    if (count < Math.max(2, minReturns)) return { coefficient: null, count };
    const meanX = returns.reduce((sum, [x]) => sum + x, 0) / count;
    const meanY = returns.reduce((sum, [, y]) => sum + y, 0) / count;
    let squaresX = 0;
    let squaresY = 0;
    let covariance = 0;
    for (const [x, y] of returns) {
      const dx = x - meanX;
      const dy = y - meanY;
      squaresX += dx * dx;
      squaresY += dy * dy;
      covariance += dx * dy;
    }
    const divisor = Math.sqrt(squaresX * squaresY);
    const coefficient =
      divisor > 0
        ? roundMetric(Math.max(-1, Math.min(1, covariance / divisor)), 4)
        : null;
    return { coefficient, count };
  };
  return {
    symbols,
    matrix: symbols.map((left) =>
      symbols.map((right) =>
        pearson(histories.get(left)!, histories.get(right)!),
      ),
    ),
  };
}

export interface MarketAlert {
  id: string;
  title: string;
  severity: "watch" | "high";
  indicator: string;
  current: number;
  previous: number;
  threshold: number;
  unit: "bp" | "index" | "percent";
  source: string;
  observedAt: string;
  detectedAt: string;
  explanation: string;
  href: string;
}

interface AlertInputs extends DataOptions {
  macro: SeriesMap;
  prices?: SeriesMap;
  spreadUnits?: Readonly<Record<string, SpreadUnit>>;
  cooldownDays?: number;
  recentAlerts?: readonly MarketAlert[];
}

export function evaluateMarketAlerts(input: AlertInputs): MarketAlert[] {
  const asOf = input.asOf ?? new Date().toISOString();
  const date = calendarDate(asOf);
  if (!date) return [];
  const alerts: MarketAlert[] = [];
  const cooldownDays = input.cooldownDays ?? 3;
  const check = (
    key: string,
    title: string,
    series: readonly SeriesPoint[],
    threshold: number,
    unit: MarketAlert["unit"],
    indicator: string,
    href: string,
    severity: MarketAlert["severity"],
    window = 1,
  ) => {
    const latest = series.at(-1);
    const last = series.at(-2);
    const baseline = series.at(-window - 1);
    const priorBaseline = series.at(-window - 2);
    if (
      !latest ||
      !last ||
      !baseline ||
      Date.parse(date) - Date.parse(latest.date) > 7 * 86_400_000
    )
      return;
    const current = window === 1 ? latest.value : latest.value - baseline.value;
    const previous =
      window === 1
        ? last.value
        : priorBaseline
          ? last.value - priorBaseline.value
          : null;
    if (previous === null || current <= threshold || previous > threshold)
      return;
    const id = key + ":" + latest.date;
    if (
      input.recentAlerts?.some(
        (alert) =>
          alert.id === id ||
          (alert.id.startsWith(key + ":") &&
            Math.abs(Date.parse(date) - Date.parse(alert.detectedAt)) <
              cooldownDays * 86_400_000),
      )
    )
      return;
    alerts.push({
      id,
      title,
      severity,
      indicator,
      current: roundMetric(current),
      previous: roundMetric(previous),
      threshold,
      unit,
      source: "FRED",
      observedAt: latest.publicationDate ?? latest.date,
      detectedAt: asOf,
      explanation:
        "Latest observation crossed above the configured monitoring threshold.",
      href,
    });
  };
  const credit = creditSnapshot(input.macro, input, input.spreadUnits);
  const highYield =
    credit.find((row) => row.code === "BAMLH0A0HYM2")?.points ?? [];
  check(
    "hy-widens",
    "High-yield spread widens rapidly",
    highYield,
    25,
    "bp",
    "US high-yield five-session spread change",
    "/credit",
    "watch",
    5,
  );
  check(
    "hy-400",
    "High-yield spread above 400 bp",
    highYield,
    400,
    "bp",
    "US high-yield OAS",
    "/credit",
    "watch",
  );
  check(
    "hy-500",
    "High-yield spread above 500 bp",
    highYield,
    500,
    "bp",
    "US high-yield OAS",
    "/credit",
    "high",
  );
  const ig = credit.find((row) => row.code === "BAMLC0A0CM")?.points ?? [];
  check(
    "ig-widens",
    "Investment-grade spread widens rapidly",
    ig,
    10,
    "bp",
    "US investment-grade five-session spread change",
    "/credit",
    "watch",
    5,
  );
  const vix = visibleSeries(input.macro.VIXCLS, input);
  check(
    "vix-25",
    "VIX above 25",
    vix,
    25,
    "index",
    "VIX",
    "/volatility",
    "watch",
  );
  check(
    "vix-35",
    "VIX above 35",
    vix,
    35,
    "index",
    "VIX",
    "/volatility",
    "high",
  );
  return alerts;
}

export function analyzeMarket(
  input: RiskInputs & { spreadUnits?: Readonly<Record<string, SpreadUnit>> },
  settings: RiskSettings = {},
) {
  const options = {
    asOf: input.asOf,
    requirePublication: input.requirePublication,
  };
  const series = (symbol: string) =>
    visibleSeries(input.prices?.[symbol], options);
  const spy = series("SPY");
  const liquidity = buildLiquidityProxy(input.macro, options);
  const vix = visibleSeries(input.macro.VIXCLS, options);
  const vixLatest = vix.at(-1);
  return {
    risk: calculateRisk(input, settings),
    credit: creditSnapshot(input.macro, options, input.spreadUnits),
    liquidity: {
      points: liquidity,
      latest: liquidity.at(-1) ?? null,
      change1w: changeOver(liquidity, 1),
      change4w: changeOver(liquidity, 4),
      change13w: changeOver(liquidity, 13),
    },
    breadth: BREADTH_PAIRS.map(([base, benchmark]) => {
      const points = relativeStrength(series(base), series(benchmark));
      return {
        symbol: base + "/" + benchmark,
        latest: points.at(-1) ?? null,
        points,
        return5d: changeOver(points, 5, true),
        return20d: changeOver(points, 20, true),
      };
    }),
    volatility: {
      vix: vixLatest ?? null,
      change1d: changeOver(vix, 1),
      percentile52w:
        vixLatest && vix.length >= 253
          ? percentile(
              vixLatest.value,
              vix.slice(-253, -1).map(({ value }) => value),
            )
          : null,
      realized10d: realizedVolatility(spy, 10),
      realized20d: realizedVolatility(spy, 20),
      realized60d: realizedVolatility(spy, 60),
      vix3m: visibleSeries(input.macro.VXVCLS, options).at(-1) ?? null,
    },
    sectors: screenPrices(
      Object.fromEntries(
        SECTOR_ETFS.map((symbol) => [symbol, input.prices?.[symbol]]),
      ),
      options,
    ).sort((a, b) => (b.return20d ?? -Infinity) - (a.return20d ?? -Infinity)),
    alerts: evaluateMarketAlerts(input),
  };
}
