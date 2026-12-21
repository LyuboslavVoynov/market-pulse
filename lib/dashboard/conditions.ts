import { buildLiquidityProxy } from "../analytics/credit";
import type { SeriesMap } from "../analytics/series";

export type Reading = {
  tone: "Bullish" | "Neutral" | "Bearish" | "Unavailable";
  date?: string;
  start?: string;
  comparison?: string;
  prior?:number;
  latest?:number;
  value: string;
  meaning: string;
};

const days = (a:string,b:string) => (Date.parse(a)-Date.parse(b))/86400000;

export function liquidityReading(series:SeriesMap,today:string): Reading {
  const points = buildLiquidityProxy(series);
  const last = points.at(-1), prior = points.at(-2);
  if (!last || !prior || days(last.date,prior.date) !== 7 || !(days(today,last.date) >= 0 && days(today,last.date) <= 10)
    || !Number.isFinite(last.value-prior.value) || prior.value <= 0)
    return {tone:"Unavailable",value:"No weekly comparison",meaning:"Two recent weekly readings needed"};
  const delta = last.value-prior.value;
  const change = delta/prior.value;
  const tone = change >= 0.005 ? "Bullish" : change <= -0.005 ? "Bearish" : "Neutral";
  const billions = (n:number) => "$"+n.toLocaleString("en-US",{minimumFractionDigits:1,maximumFractionDigits:1})+"bn";
  const comparison = billions(prior.value)+" → "+billions(last.value);
  return {tone,prior:prior.value,latest:last.value,date:last.date,start:prior.date,comparison,value:(delta >= 0 ? "+" : "−")+"$"+Math.abs(delta).toFixed(1)+"bn ("+(change > 0 ? "+" : "")+(change*100).toFixed(2)+"%)",
    meaning:tone === "Bullish" ? "More cash may support riskier assets" :
      tone === "Bearish" ? "Less cash may weigh on riskier assets" : "Cash availability little changed"};
}

export function volatilityReading(series:SeriesMap,today:string): Reading {
  const quarter = new Map(series.VXVCLS?.map(p=>[p.date,p.value]));
  const month = series.VIXCLS?.filter(p=>quarter.has(p.date) && p.date <= today).at(-1);
  const longer = month && quarter.get(month.date);
  if (!month || !longer || longer <= 0 || month.value <= 0 || !Number.isFinite(month.value+longer) || days(today,month.date)>4)
    return {tone:"Unavailable",value:"No matched close",meaning:"Both volatility readings needed"};
  const ratio = month.value/longer;
  const tone = ratio > 1.05 ? "Bearish" : ratio < 0.95 ? "Bullish" : "Neutral";
  const comparison = Math.abs(ratio-1) < 0.0005 ? "Same expected volatility" :
    (Math.abs(ratio-1)*100).toFixed(1)+"% "+(ratio < 1 ? "below" : "above")+" the 3-month reading";
  return {tone,date:month.date,comparison,value:"1 month "+month.value.toFixed(1)+" · 3 months "+longer.toFixed(1),
    meaning:tone === "Bullish" ? "Smaller swings expected near term" :
      tone === "Bearish" ? "Bigger swings expected near term" : "Similar risk across both periods"};
}
