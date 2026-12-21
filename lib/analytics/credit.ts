import {roundMetric, visibleSeries} from "./series";
import type { DataOptions, SeriesMap, SeriesPoint } from "./series";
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
