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

export function percentile(
  value: number,
  sample: readonly number[],
): number | null {
  const valid = sample.filter(Number.isFinite);
  if (!Number.isFinite(value) || !valid.length) return null;
  let below = 0;
  let equal = 0;
  for (const item of valid) {
    if (item < value) below++;
    if (item === value) equal++;
  }
  return (100 * (below + equal / 2)) / valid.length;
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

export function changeOver(
  points: readonly SeriesPoint[],
  periods: number,
  relative = false,
): number | null {
  if (!Number.isInteger(periods) || periods < 1) return null;
  const latest = points.at(-1)?.value;
  const prior = points.at(-periods - 1)?.value;
  if (latest === undefined || prior === undefined || (relative && prior <= 0))
    return null;
  return relative ? 100 * (latest / prior - 1) : latest - prior;
}

export function movingAverage(
  points: readonly SeriesPoint[],
  periods: number,
): number | null {
  if (!Number.isInteger(periods) || periods < 1 || points.length < periods)
    return null;
  return (
    points.slice(-periods).reduce((sum, point) => sum + point.value, 0) /
    periods
  );
}

export function realizedVolatility(
  points: readonly SeriesPoint[],
  sessions: number,
): number | null {
  if (
    !Number.isInteger(sessions) ||
    sessions < 2 ||
    points.length < sessions + 1
  )
    return null;
  const closes = points.slice(-(sessions + 1));
  if (closes.some(({ value }) => value <= 0)) return null;
  const returns = closes
    .slice(1)
    .map(({ value }, index) => Math.log(value / closes[index].value));
  const average = returns.reduce((sum, value) => sum + value, 0) / sessions;
  const variance =
    returns.reduce((sum, value) => sum + (value - average) ** 2, 0) /
    (sessions - 1);
  return 100 * Math.sqrt(252 * variance);
}

export function roundMetric(value: number, places = 2): number {
  const scale = 10 ** places;
  return Math.round(value * scale) / scale;
}
