import type { ChartPoint } from "./model";

type Inputs = Partial<Record<"SPY" | "RSP" | "IWM" | "XLP" | "XLU" | "XLV" | "HY" | "VIX" | "US10Y", ChartPoint[]>>;
export type Check = { name: string; label: string; date?: string; detail: string; tone: "up" | "down" | "neutral" };

export function divergences(input: Inputs, today: string): Check[] {
  const days = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / 86400000;
  function check(name: string, keys: (keyof Inputs)[], evaluate: (spy: number, ...moves: number[]) => [string, Check["tone"]] | undefined): Check {
    const missing: Check = { name, label: "Unavailable", detail: "Two recent matching closes required", tone: "neutral" };
    const spy = input.SPY ?? [];
    const series = keys.map(key => new Map(input[key]?.map(p => [p.date, p.value])));
    // Allow publication lag, but never bridge a missing SPY session.
    let end = spy.length - 1;
    while (end > 0 && (spy[end].date >= today || !series.every(s => s.has(spy[end].date)))) end--;
    if (end < 1) return missing;
    const { date, value } = spy[end];
    const prior = spy[end - 1];
    if (!(days(today,date) <= 4 && days(date,prior.date) <= 4 && days(date,prior.date) > 0)) return missing;
    const pct = (a: number, b: number) => a > 0 && b > 0 ? (b/a - 1)*100 : NaN;
    const moves = [pct(prior.value,value)];
    const units = ["%"];
    for (const [i,key] of keys.entries()) {
      const a = series[i].get(prior.date), b = series[i].get(date);
      if (a == null || b == null) return missing;
      const bp = key === "US10Y" || key === "HY";
      units.push(bp ? "bp" : key === "VIX" ? " pts" : "%");
      moves.push(key === "US10Y" ? (b-a)*100 : bp || key === "VIX" ? b-a : pct(a,b));
    }
    if (!moves.every(Number.isFinite)) return missing;
    const [label,tone] = evaluate(moves[0], ...moves.slice(1)) ?? ["No signal","neutral"];
    const detail = prior.date + " → " + date + " · " + moves.map((v,i) =>
      (i ? keys[i-1] : "SPY") + " " + (v > 0 ? "+" : "") + v.toFixed(2) + units[i]).join(" · ");
    return { name, date, label, tone, detail };
  }
  return [
    check("Credit", ["HY"], (spy,hy) => spy > 0 && hy > 0 ? ["Spreads widen","down"] :
      spy > 0 && hy < 0 ? ["Rally confirmed","up"] : undefined),
    check("Breadth", ["RSP"], (spy,rsp) => spy > 0 && rsp < 0 ? ["Narrow rally","down"] : undefined),
    check("Volatility", ["VIX"], (spy,vix) => spy > 0 && vix > 0 ? ["VIX rising with stocks","down"] : undefined),
    check("Small caps", ["IWM","RSP"], (spy,iwm,rsp) => iwm > spy && rsp > spy ? ["Broader leadership","up"] : undefined),
    check("Defensives", ["US10Y","XLP","XLU","XLV"], (spy,yieldMove,xlp,xlu,xlv) =>
      yieldMove < 0 && (xlp+xlu+xlv)/3 > spy ? ["Defensive rotation","down"] : undefined),
  ];
}
