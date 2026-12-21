import type { MarketSummaryData } from "./model";

const signed = (n:number) => (n > 0 ? "+" : "") + n.toFixed(2) + "%";

export function smartMoney(positioning: MarketSummaryData["positioning"]) {
  const points = positioning.lines.find(line => line.name === "Asset managers")?.points;
  const last = points?.at(-1), prior = points?.at(-2);
  if (!last || !prior || !Number.isFinite(last.value) || !Number.isFinite(prior.value) || prior.date >= last.date)
    return { tone:"Unavailable", headline: "Position change unavailable", detail: "Two CFTC reports needed", date: "" };
  const delta = Number((last.value - prior.value).toFixed(2));
  const headline = delta === 0 ? "Position unchanged"
    : last.value > 0 ? delta < 0 ? "Less bullish" : "More bullish"
    : last.value < 0 ? delta < 0 ? "More bearish" : "Less bearish"
    : "Bets evenly balanced";
  const detail = delta < 0 ? "Possible protection against a drop" :
    delta > 0 ? "Possible increase in risk appetite" : "No shift in net exposure";
  const tone = last.value > 0 && delta > 0 ? "Bullish"
    : last.value < 0 && delta < 0 ? "Bearish" : "Neutral";
  return { tone, headline, detail, date:last.date, move:signed(prior.value)+" → "+signed(last.value), start:prior.date };
}

export function investorBrief(regime: MarketSummaryData["regime"]) {
  const factor = (name:string) => regime?.factors.find(f => f.name === name);
  const stocks = factor("SPY"), credit = factor("High yield");
  if (!stocks || !credit || regime?.spread == null || regime.priorSpread == null) return {
    tone:"Unavailable", market:"Spread unavailable", meaning:"Waiting for matching closes",
    watchTone:"Unavailable", watch:"No credit comparison", why:"Five trading sessions needed",
  };
  const tone = credit.vote > 0 ? "Bullish" : credit.vote < 0 ? "Bearish" : "Neutral";
  const market = (regime.priorSpread/100).toFixed(2)+" → "+(regime.spread/100).toFixed(2)+" percentage points";
  const meaning = "Extra yield over US government bonds";
  const trend = "S&P 500 "+stocks.move+" · spreads "+(credit.vote > 0 ? "narrowing" : credit.vote < 0 ? "widening" : "steady");
  const watchTone = credit.vote < 0 ? "Bearish" : credit.vote > 0 && stocks.vote > 0 ? "Bullish" : "Neutral";
  const why = credit.vote < 0 ? (stocks.vote > 0 ? "Watch for a stock rally that loses support" : "Watch for stress spreading to more companies")
    : credit.vote > 0 ? (stocks.vote > 0 ? "Watch for spreads rising again as stocks climb" : "Watch whether stocks follow credit’s recovery")
    : "Watch for a wider spread as an early warning";
  return {tone, market, meaning, watchTone, watch:trend, why};
}
