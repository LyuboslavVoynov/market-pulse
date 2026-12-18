import {
  changeOver,
  movingAverage,
  percentile,
  roundMetric,
  visibleSeries,
} from "./series";
import type { DataOptions, SeriesMap, SeriesPoint } from "./series";

export type SpreadUnit = "percent" | "bp";

export function spreadToBasisPoints(
  value: number,
  unit: SpreadUnit,
): number | null {
  if (!Number.isFinite(value) || (unit !== "percent" && unit !== "bp"))
    return null;
  return roundMetric(unit === "percent" ? value * 100 : value);
}

const CREDIT_SERIES = {
  BAMLH0A0HYM2: "US high-yield OAS",
  BAMLC0A0CM: "US investment-grade OAS",
  BAMLC0A4CBBB: "US BBB OAS",
  BAMLC0A1CAAA: "US AAA OAS",
  BAMLC0A2CAA: "US AA OAS",
  BAMLC0A3CA: "US A OAS",
  BAMLH0A1HYBB: "US BB OAS",
  BAMLH0A2HYB: "US B OAS",
  BAMLH0A3HYC: "US CCC and lower OAS",
};

export function creditSnapshot(
  macro: SeriesMap,
  options: DataOptions = {},
  units: Readonly<Record<string, SpreadUnit>> = {},
) {
  return Object.entries(CREDIT_SERIES).map(([code, label]) => {
    const points = visibleSeries(macro[code], options).flatMap((point) => {
      const basisPoints = spreadToBasisPoints(
        point.value,
        units[code] ?? "percent",
      );
      return basisPoints === null ? [] : [{ ...point, value: basisPoints }];
    });
    const latest = points.at(-1);
    const oneDay = changeOver(points, 1);
    const fiveDays = changeOver(points, 5);
    return {
      code,
      label,
      basisPoints: latest?.value ?? null,
      date: latest?.date ?? null,
      change1d: oneDay === null ? null : roundMetric(oneDay),
      change5d: fiveDays === null ? null : roundMetric(fiveDays),
      average20d: movingAverage(points, 20),
      percentile52w:
        latest && points.length >= 253
          ? percentile(
              latest.value,
              points.slice(-253, -1).map(({ value }) => value),
            )
          : null,
      points,
    };
  });
}

export function impliedDefaultProbability(
  spreadBp: number,
  years: number,
  recoveryRate = 0.4,
): number | null {
  if (
    ![spreadBp, years, recoveryRate].every(Number.isFinite) ||
    spreadBp < 0 ||
    years < 0 ||
    recoveryRate < 0 ||
    recoveryRate >= 1
  ) {
    return null;
  }
  const hazardRate = spreadBp / 10_000 / (1 - recoveryRate);
  return -Math.expm1(-hazardRate * years);
}

const LIQUIDITY_SOURCE_UNITS = {
  WALCL: "million",
  WTREGEN: "million",
  RRPONTSYD: "billion",
} as const;

export function toBillions(value: number, unit: "million" | "billion"): number {
  return unit === "million" ? value / 1000 : value;
}

export function buildLiquidityProxy(
  macro: SeriesMap,
  options: DataOptions = {},
): SeriesPoint[] {
  const assets = visibleSeries(macro.WALCL, options);
  const treasury = new Map(
    visibleSeries(macro.WTREGEN, options).map((point) => [point.date, point]),
  );
  const repo = visibleSeries(macro.RRPONTSYD, options);
  let repoIndex = -1;
  return assets.flatMap((point) => {
    while (repo[repoIndex + 1] && repo[repoIndex + 1].date <= point.date)
      repoIndex++;
    const tga = treasury.get(point.date);
    const rrp = repo[repoIndex];
    if (
      !tga ||
      !rrp ||
      Date.parse(point.date) - Date.parse(rrp.date) > 7 * 86_400_000
    )
      return [];
    const releases = [
      point.publicationDate,
      tga.publicationDate,
      rrp.publicationDate,
    ];
    const vintages = [
      point.vintageDate,
      tga.vintageDate,
      rrp.vintageDate,
    ].filter((value): value is string => !!value);
    const value =
      toBillions(point.value, LIQUIDITY_SOURCE_UNITS.WALCL) -
      toBillions(tga.value, LIQUIDITY_SOURCE_UNITS.WTREGEN) -
      toBillions(rrp.value, LIQUIDITY_SOURCE_UNITS.RRPONTSYD);
    return [
      {
        date: point.date,
        value: roundMetric(value, 3),
        publicationDate: releases.every(Boolean)
          ? releases.sort().at(-1)
          : undefined,
        vintageDate: vintages.sort().at(-1),
      },
    ];
  });
}
