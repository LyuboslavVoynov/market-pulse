export type Freshness =
  | "LIVE"
  | "DELAYED"
  | "DAILY"
  | "WEEKLY"
  | "MONTHLY"
  | "QUARTERLY"
  | "STALE"
  | "UNAVAILABLE"
  | "MODEL-DERIVED";

export interface Quote {
  symbol: string;
  price: number;
  previousClose: number;
  open: number | null;
  high: number | null;
  low: number | null;
  change: number;
  changePercent: number;
  observedAt: string;
  retrievedAt: string;
  provider: string;
  freshness: Freshness;
  freshnessNote?: string;
}

export interface Observation {
  date: string;
  value: number;
  publicationDate?: string;
  vintageDate?: string;
}

export interface MarketStatus {
  exchange: string;
  isOpen: boolean;
  session: "pre-market" | "regular" | "post-market" | null;
  timezone: string;
  holiday: string | null;
  observedAt: string;
  retrievedAt: string;
  provider: string;
}

export interface HistoricalPrice {
  symbol: string;
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  adjustedClose: number | null;
  volume: number | null;
  provider: string;
  retrievedAt: string;
}

export type ProviderState = "ok" | "partial" | "unconfigured" | "unavailable";
export interface ProviderResult<T> {
  data: T;
  state: ProviderState;
  message?: string;
  failures?: Record<string, string>;
}

export interface ProviderHealth {
  provider: string;
  state: ProviderState | "idle";
  lastSuccess: string | null;
  requestCount: number;
  failedRequests: number;
  remainingMinuteBudget: number | null;
  remainingDailyBudget?: number;
  message?: string;
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function normaliseSymbol(value: string): string | null {
  const symbol = value.trim().toUpperCase();
  return /^[A-Z][A-Z0-9.-]{0,11}$/.test(symbol) ? symbol : null;
}
