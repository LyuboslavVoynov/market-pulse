export type ChartPoint = { date: string; value: number };
export type ChartLine = { name: string; color: string; points: ChartPoint[] };
export type SummaryTrend = { lines: ChartLine[]; source: string; note?: string };
export type MarketSummaryData = {
  liquidity?: import("./conditions").Reading;
  volatilitySignal?: import("./conditions").Reading;
  regime?: ReturnType<typeof import("./regime").marketRegime>;
  checks?: import("./divergences").Check[];
  spy?:ChartPoint[];
  previousGap?:{date:string;value:number};
  credit: SummaryTrend;
  positioning: SummaryTrend;
  volatility: SummaryTrend;
  macro: SummaryTrend;
  breadth: SummaryTrend;
};
export type Metric = {
  symbol: string; name: string; value: number | null; change: number | null;
  previousClose?: number; previousDate?: string;
  freshness: string; provider?: string; asOf?: string; refreshedAt?: string;
};
