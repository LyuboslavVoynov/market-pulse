import type { ChartPoint } from "./model";

type Inputs = Partial<Record<"SPY" | "RSP" | "HY" | "VIX", ChartPoint[]>>;
type Factor = { name: string; move: string; vote: number; reason: string };

export function marketRegime(input: Inputs, today: string) {
  const days = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / 86400000;
  const spy = (input.SPY ?? []).filter(p => p.date < today);
  const signed = (n: number) => (n > 0 ? "+" : "") + n.toFixed(2);
  // Prefer complete coverage, then the newest window with at least three factors.
  let best: { priorSpread: number | null; spread: number | null; start: string; date: string; factors: Factor[] } | undefined;
  for (let i = spy.length - 1; i >= 5; i--) {
    const end = spy[i], start = spy[i-5];
    if (days(today,end.date) > 4) break;
    if (!(days(today,end.date) > 0 && days(end.date,start.date) <= 10 && days(end.date,start.date) >= 5)) continue;
    const change = (key: keyof Inputs) => {
      const a = input[key]?.find(p => p.date === start.date)?.value;
      const b = input[key]?.find(p => p.date === end.date)?.value;
      return a && b && a > 0 && b > 0 && Number.isFinite(a+b) ? [a,b] : null;
    };
    if (!change("SPY")) continue;
    const factors: Factor[] = [];
    function add(name: string, value: number, unit: string, threshold: number, positive: string, negative: string, inverse = false) {
      const rounded = Number(value.toFixed(2));
      const score = inverse ? -rounded : rounded;
      const vote = score >= threshold ? 1 : score <= -threshold ? -1 : 0;
      factors.push({ name, move: signed(rounded)+unit, vote, reason: vote > 0 ? positive : vote < 0 ? negative : "Little change" });
    }
    const stocks = (end.value/start.value-1)*100;
    add("SPY", stocks, "%", 0.5, "Stocks rose", "Stocks fell");
    const rsp = change("RSP"), credit = change("HY"), vix = change("VIX");
    if (rsp) add("RSP vs SPY", (rsp[1]/rsp[0]-1)*100-stocks, " pp", 0.25, "Equal weight led", "Equal weight lagged");
    if (credit) add("High yield", credit[1]-credit[0], " bp", 5, "Spreads narrowed", "Spreads widened", true);
    if (vix) add("VIX", vix[1]-vix[0], " pts", 1, "Volatility fell", "Volatility rose", true);
    if (factors.length >= 3 && (!best || factors.length > best.factors.length)) {
      best = { priorSpread: credit?.[0] ?? null, spread: credit?.[1] ?? null, start:start.date, date:end.date, factors };
      if (factors.length === 4) break;
    }
  }
  if (!best) return null;
  const score = best.factors.reduce((sum,f) => sum + f.vote, 0);
  const label = score >= 2 ? "Risk On" : score <= -2 ? "Risk Off" : "Neutral";
  return { ...best, score, label };
}
