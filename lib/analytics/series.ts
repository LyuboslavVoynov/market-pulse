export interface SeriesPoint {
  date: string;
  value: number;
  publicationDate?: string;
  vintageDate?: string;
}

export type SeriesMap = Readonly<
  Record<string, readonly SeriesPoint[] | undefined>
>;

export interface DataOptions {
  asOf?: string;
  requirePublication?: boolean;
}

export function calendarDate(timestamp: string): string | null {
  const date = timestamp.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed = new Date(date);
  return Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === date
    ? date
    : null;
}

export function visibleSeries(
  points: readonly SeriesPoint[] = [],
  options: DataOptions = {},
): SeriesPoint[] {
  const asOf = calendarDate(options.asOf ?? new Date().toISOString());
  if (!asOf) return [];
  const byDate = new Map<string, { available: string; point: SeriesPoint }>();
  for (const point of points) {
    const date = calendarDate(point.date);
    const publication = point.publicationDate
      ? calendarDate(point.publicationDate)
      : null;
    const vintage = point.vintageDate ? calendarDate(point.vintageDate) : null;
    if (
      !date ||
      date > asOf ||
      !Number.isFinite(point.value) ||
      (options.requirePublication && !publication)
    )
      continue;
    if (
      (point.publicationDate && !publication) ||
      (point.vintageDate && !vintage)
    )
      continue;
    const available =
      [date, publication, vintage]
        .filter((value): value is string => value !== null)
        .sort()
        .at(-1) ?? date;
    if (available > asOf) continue;
    const existing = byDate.get(date);
    if (!existing || available >= existing.available)
      byDate.set(date, { available, point: { ...point, date } });
  }
  return [...byDate.values()]
    .map(({ point }) => point)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function relativeStrength(
  numerator: readonly SeriesPoint[],
  denominator: readonly SeriesPoint[],
): SeriesPoint[] {
  const byDate = new Map(denominator.map((point) => [point.date, point]));
  return numerator.flatMap((point) => {
    const paired = byDate.get(point.date);
    if (!paired || point.value <= 0 || paired.value <= 0) return [];
    const publicationDate =
      point.publicationDate && paired.publicationDate
        ? [point.publicationDate, paired.publicationDate].sort().at(-1)
        : undefined;
    return [
      { date: point.date, value: point.value / paired.value, publicationDate },
    ];
  });
}

export function roundMetric(value: number, places = 2): number {
  const scale = 10 ** places;
  return Math.round(value * scale) / scale;
}
