import { calendarDate, realizedVolatility, visibleSeries } from "./series";
import type { SeriesPoint } from "./series";

export interface HistoricalSignal {
  id: string;
  observedAt: string;
  /** Actual first public availability of the observation vintage used by this signal. */
  availableAt: string;
}

interface BacktestOutcome {
  sessions: number;
  returnPct: number | null;
  maxDrawdownPct: number | null;
  annualizedVolPct: number | null;
}

interface BacktestRecord {
  signalId: string;
  observedAt: string;
  availableAt: string;
  entryDate: string | null;
  outcomes: BacktestOutcome[];
}

export interface BacktestOptions {
  dateFrom?: string;
  dateTo?: string;
  thresholdDrawdown?: number;
}

export function evaluateBacktest(
  signals: readonly HistoricalSignal[],
  prices: readonly SeriesPoint[],
  options: BacktestOptions = {},
) {
  // Filter before deduplicating. A later price revision must not replace a vintage
  // that was already available in the selected evaluation window.
  const closes = visibleSeries(prices, { asOf: options.dateTo }).filter(
    (point) => point.value > 0,
  );
  const ids = new Set<string>();
  const records: BacktestRecord[] = [];
  for (const signal of [...signals].sort((a, b) =>
    a.availableAt.localeCompare(b.availableAt),
  )) {
    const available = calendarDate(signal.availableAt);
    const observed = calendarDate(signal.observedAt);
    if (!observed || !available || available < observed || ids.has(signal.id))
      continue;
    if (
      (options.dateFrom && available < options.dateFrom) ||
      (options.dateTo && available > options.dateTo)
    )
      continue;
    ids.add(signal.id);
    // A publication can arrive after the close. Use the first close strictly
    // after first public availability for date-only and timestamped signals alike.
    const start = closes.findIndex((point) => point.date > available);
    const entry = closes[start];
    const outcomes = [5, 20, 60].map((sessions) => {
      const exit = closes[start + sessions];
      if (!entry || !exit)
        return {
          sessions,
          returnPct: null,
          maxDrawdownPct: null,
          annualizedVolPct: null,
        };
      const window = closes.slice(start, start + sessions + 1);
      let maxDrawdownPct = 0;
      let peak = entry.value;
      for (const { value } of window) {
        peak = Math.max(peak, value);
        maxDrawdownPct = Math.max(maxDrawdownPct, 100 * (1 - value / peak));
      }
      return {
        sessions,
        returnPct: 100 * (exit.value / entry.value - 1),
        maxDrawdownPct,
        annualizedVolPct: realizedVolatility(window, sessions),
      };
    });
    records.push({
      signalId: signal.id,
      observedAt: signal.observedAt,
      availableAt: signal.availableAt,
      entryDate: entry?.date ?? null,
      outcomes,
    });
  }
  const threshold = options.thresholdDrawdown ?? 10;
  if (!Number.isFinite(threshold) || threshold <= 0 || threshold > 100)
    throw new RangeError(
      "Drawdown threshold must be positive and at most 100 percent.",
    );
  const summary = [5, 20, 60].map((sessions) => {
    const complete = records.flatMap((record) =>
      record.outcomes.filter(
        (outcome) =>
          outcome.sessions === sessions &&
          outcome.returnPct !== null &&
          outcome.maxDrawdownPct !== null,
      ),
    );
    const average = (key: "returnPct" | "maxDrawdownPct") =>
      complete.length
        ? complete.reduce((sum, outcome) => sum + outcome[key]!, 0) /
          complete.length
        : null;
    const stressEvents = complete.filter(
      (outcome) => outcome.maxDrawdownPct! >= threshold,
    ).length;
    return {
      sessions,
      sampleSize: complete.length,
      averageReturnPct: average("returnPct"),
      averageMaxDrawdownPct: average("maxDrawdownPct"),
      precision: complete.length ? stressEvents / complete.length : null,
    };
  });
  return { records, summary, thresholdDrawdown: threshold };
}
