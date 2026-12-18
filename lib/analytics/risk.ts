import { buildLiquidityProxy } from "./credit";
import {
  percentile,
  realizedVolatility,
  relativeStrength,
  roundMetric,
  visibleSeries,
} from "./series";
import type { DataOptions, SeriesMap, SeriesPoint } from "./series";

const COMPONENTS = {
  credit: { label: "Credit stress", weight: 30 },
  volatility: { label: "Volatility", weight: 20 },
  liquidity: { label: "Macro and liquidity", weight: 20 },
  breadth: { label: "Breadth and rotation", weight: 15 },
  positioning: { label: "Institutional positioning", weight: 15 },
} as const;

export type RiskKey = keyof typeof COMPONENTS;
export type RiskRegime =
  "Risk-on" | "Neutral" | "Caution" | "High stress" | "Unavailable";

export interface RiskComponent {
  key: RiskKey;
  label: string;
  score: number | null;
  weight: number;
  contribution: number | null;
  indicators: { id: string; score: number | null }[];
  missing: string[];
}

export interface RiskResult {
  score: number | null;
  regime: RiskRegime;
  coverage: number;
  confidence: "Unavailable" | "Low" | "Moderate" | "High";
  components: RiskComponent[];
  asOf: string;
  methodologyVersion: string;
}

export interface RiskInputs extends DataOptions {
  macro: SeriesMap;
  prices?: SeriesMap;
  positioning?: readonly SeriesPoint[];
}

export interface RiskSettings {
  weights?: Partial<Record<RiskKey, number>>;
  thresholds?: readonly [number, number, number];
  lookback?: number;
  minHistory?: number;
  minCoverage?: number;
}

const DEFAULT_THRESHOLDS = [25, 50, 75] as const;

function classify(
  score: number | null,
  thresholds: readonly [number, number, number],
): RiskRegime {
  if (score === null) return "Unavailable";
  if (score <= thresholds[0]) return "Risk-on";
  if (score <= thresholds[1]) return "Neutral";
  if (score <= thresholds[2]) return "Caution";
  return "High stress";
}

function changes(points: readonly SeriesPoint[], lag: number): SeriesPoint[] {
  return points
    .slice(lag)
    .map((point, index) => ({
      ...point,
      value: point.value - points[index].value,
    }));
}

export function calculateRisk(
  input: RiskInputs,
  settings: RiskSettings = {},
): RiskResult {
  const asOf = input.asOf ?? new Date().toISOString();
  const options = { asOf, requirePublication: input.requirePublication };
  const lookback = settings.lookback ?? 252;
  const minHistory = settings.minHistory ?? 25;
  const minCoverage = settings.minCoverage ?? 50;
  const thresholds = settings.thresholds ?? DEFAULT_THRESHOLDS;
  if (
    !Number.isInteger(lookback) ||
    !Number.isInteger(minHistory) ||
    minHistory < 2 ||
    lookback < minHistory ||
    !Number.isFinite(minCoverage) ||
    minCoverage < 0 ||
    minCoverage > 100 ||
    thresholds.some(
      (value, index) =>
        !Number.isFinite(value) ||
        value <= (thresholds[index - 1] ?? 0) ||
        value >= 100,
    )
  ) {
    throw new RangeError("Invalid risk model settings.");
  }
  const macro = (id: string) => visibleSeries(input.macro[id], options);
  const prices = (symbol: string) =>
    visibleSeries(input.prices?.[symbol], options);
  const spy = prices("SPY");
  const vix = macro("VIXCLS");
  const realized = spy.slice(20).flatMap((point, index) => {
    const value = realizedVolatility(spy.slice(index, index + 21), 20);
    return value === null ? [] : [{ ...point, value }];
  });
  const breadthInputs = ["RSP", "IWM", "SMH"].map((symbol) => ({
    id: symbol + "/SPY 20-session change",
    points: changes(relativeStrength(prices(symbol), spy), 20),
    inverse: true,
  }));
  const inputs = {
    credit: [
      { id: "High-yield OAS", points: macro("BAMLH0A0HYM2") },
      { id: "Investment-grade OAS", points: macro("BAMLC0A0CM") },
      {
        id: "High-yield 5-session widening",
        points: changes(macro("BAMLH0A0HYM2"), 5),
      },
    ],
    volatility: [
      { id: "VIX", points: vix },
      { id: "SPY 20-session realized volatility", points: realized },
    ],
    liquidity: [
      {
        id: "National Financial Conditions Index",
        points: macro("NFCI"),
        cadenceDays: 21,
      },
      {
        id: "Net liquidity proxy 4-week change",
        points: changes(buildLiquidityProxy(input.macro, options), 4),
        inverse: true,
        cadenceDays: 21,
      },
    ],
    breadth: breadthInputs,
    positioning: [
      {
        id: "Leveraged-money net long crowding",
        points: visibleSeries(input.positioning, options),
        cadenceDays: 21,
      },
    ],
  } satisfies Record<
    RiskKey,
    {
      id: string;
      points: SeriesPoint[];
      inverse?: boolean;
      cadenceDays?: number;
    }[]
  >;

  const components: RiskComponent[] = [];
  let configuredWeight = 0;
  let coveredWeight = 0;
  let effectiveWeight = 0;
  const cutoff = Date.parse(asOf.slice(0, 10));
  const weightedScores = [];
  for (const key of Object.keys(COMPONENTS) as RiskKey[]) {
    const weight = settings.weights?.[key] ?? COMPONENTS[key].weight;
    if (!Number.isFinite(weight) || weight < 0 || weight > 100)
      throw new RangeError("Invalid risk component weight.");
    const candidates: {
      id: string;
      points: SeriesPoint[];
      inverse?: boolean;
      cadenceDays?: number;
    }[] = inputs[key];
    const indicators = candidates.map(
      ({ id, points, inverse, cadenceDays = 10 }) => {
        const latest = points.at(-1);
        const sample = points.slice(-lookback - 1, -1);
        const age = latest
          ? cutoff - Date.parse(latest.date)
          : Number.POSITIVE_INFINITY;
        const rank =
          latest &&
          sample.length >= minHistory &&
          age >= 0 &&
          age <= cadenceDays * 86_400_000
            ? percentile(
                latest.value,
                sample.map(({ value }) => value),
              )
            : null;
        return {
          id,
          score: rank === null ? null : inverse ? 100 - rank : rank,
        };
      },
    );
    const available = indicators.flatMap(({ score }) =>
      score === null ? [] : [score],
    );
    const score = available.length
      ? available.reduce((sum, value) => sum + value, 0) / available.length
      : null;
    configuredWeight += weight;
    coveredWeight += (weight * available.length) / indicators.length;
    if (score !== null) effectiveWeight += weight;
    weightedScores.push(score === null ? 0 : score * weight);
    components.push({
      key,
      label: COMPONENTS[key].label,
      weight,
      score: score === null ? null : roundMetric(score),
      contribution: null,
      indicators: indicators.map((indicator) => ({
        ...indicator,
        score: indicator.score === null ? null : roundMetric(indicator.score),
      })),
      missing: indicators
        .filter((indicator) => indicator.score === null)
        .map(({ id }) => id),
    });
  }
  if (configuredWeight === 0)
    throw new RangeError(
      "At least one risk component needs a positive weight.",
    );
  const coverage = (100 * coveredWeight) / configuredWeight;
  const score =
    effectiveWeight > 0 && coverage >= minCoverage
      ? roundMetric(
          weightedScores.reduce((sum, value) => sum + value, 0) /
            effectiveWeight,
          1,
        )
      : null;
  for (const [index, component] of components.entries()) {
    if (score !== null && component.score !== null)
      component.contribution = roundMetric(
        weightedScores[index] / effectiveWeight,
      );
  }
  return {
    score,
    regime: classify(score, thresholds),
    coverage: roundMetric(coverage, 1),
    confidence:
      score === null
        ? "Unavailable"
        : coverage >= 85
          ? "High"
          : coverage >= 65
            ? "Moderate"
            : "Low",
    components,
    asOf,
    methodologyVersion: "mp-percentile-1",
  };
}
