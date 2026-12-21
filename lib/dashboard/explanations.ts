export const funds: Record<string, string> = {
  SPY: "Tracks the S&P 500. Larger companies carry more weight, so a few big stocks can drive the move.",
  RSP: "Gives each S&P 500 stock the same weight at rebalancing. If it beats SPY, gains are reaching beyond the largest companies or smaller members are holding up better.",
  QQQ: "Tracks the Nasdaq-100, a group of large non-financial companies. Its heavy technology weighting makes it useful for comparing growth stocks with the wider market.",
  DIA: "Tracks 30 large US companies in the Dow. Higher share prices give individual stocks more influence.",
  IWM: "Tracks smaller US companies in the Russell 2000. Compare it with SPY to see whether smaller firms are keeping up.",
  SMH: "Tracks chipmakers and equipment suppliers. It highlights expectations for semiconductor demand.",
  EFA: "Tracks developed markets outside the US and Canada. Both local stock prices and exchange rates affect its dollar return.",
  TLT: "Holds US Treasuries maturing in over 20 years. Its price is especially sensitive to long-term yields and usually falls when they rise.",
  IEF: "Holds US Treasuries maturing in 7–10 years. Its price generally rises when medium-term yields fall.",
  LQD: "Holds higher-rated corporate bonds. Rising Treasury yields or growing concerns about repayment can push its price down.",
  HYG: "Holds lower-rated corporate bonds. Weakness relative to Treasuries can signal concern about borrowers repaying debt.",
  GLD: "Tracks gold bullion, less expenses. A rise shows stronger gold prices in dollars, which can reflect currency moves or demand for protection.",
  USO: "Tracks oil through futures contracts. Replacing expiring contracts can make its return differ from the change in today's crude price.",
  UUP: "Tracks the US dollar against a basket of currencies using futures. A rise generally means the dollar strengthened.",
  XLK: "Tracks technology companies, including software and chip firms. Compare with SPY to see whether tech is leading.",
  XLF: "Tracks financial firms such as banks and insurers. Lending conditions and interest rates can affect their profits.",
  XLE: "Tracks energy companies. Oil and gas prices affect earnings, but these shares can move differently from crude itself.",
  XLI: "Tracks industrial businesses such as manufacturers and transport firms. Demand for equipment and shipping matters here.",
  XLB: "Tracks materials producers such as chemical and metals companies. Their earnings depend on commodity prices and industrial demand.",
  XLY: "Tracks optional purchases such as cars and travel. Strength can reflect confidence in household spending.",
  XLP: "Tracks sellers of essentials like groceries. These stocks can hold up relatively well when consumers cut other spending.",
  XLU: "Tracks utilities. Demand for power and water is relatively stable, but higher borrowing costs can hurt these firms.",
  XLV: "Tracks healthcare companies. Demand for treatment tends to be steadier than demand for optional purchases.",
  XLC: "Tracks communication services including media, online platforms and telecoms. Advertising and subscription demand matter here.",
  XLRE: "Tracks real estate companies and property trusts. Borrowing costs and rental income affect their valuations.",
};

const positioning = "Net S&P 500 futures contracts (long minus short) as a share of all open contracts. Positive means more longs than shorts. Positions can hedge other holdings.";
const indicators: Record<string, string> = {
  "S&P 500 ETF": funds.SPY,
  SPY: funds.SPY,
  "High yield": "Extra yield investors demand on lower-rated corporate bonds over Treasuries. 370 bp means 3.7 percentage points extra per year. A widening gap signals greater concern about credit risk.",
  "Investment grade": "Extra yield on higher-rated corporate debt over Treasuries. 100 bp equals one percentage point. Widening suggests investors want more compensation even from stronger borrowers.",
  "Asset managers": "Funds managing client assets. " + positioning,
  "Leveraged funds": "Includes hedge funds and other leveraged traders. " + positioning,
  "Liquidity · $bn": "Fed assets minus Treasury cash and reverse repos, in billions of dollars. +14 means this estimate rose by $14 billion over the dates shown. It cannot tell us how much went into stocks.",
  VIX: "S&P 500 options imply this level of volatility over the next 30 days, quoted annually. Higher means traders are pricing larger swings in either direction.",
  VIX3M: "Expected S&P 500 volatility over three months, quoted annually. When the 30-day VIX is higher, traders are pricing more turbulence near term.",
  "2-year yield": "Annual yield on two-year US government debt. It responds closely to expectations for the Fed’s next rate moves.",
  "5-year yield": "Annual yield on five-year US government debt. It reflects expectations for rates and inflation over the next several years.",
  "US 10-year yield": "Annual yield on ten-year US government debt. It is a benchmark for longer-term borrowing costs, including mortgages.",
  "30-year yield": "Annual yield on 30-year US government debt. It shows the return investors demand to lend for decades, including compensation for inflation uncertainty.",
  SOFR: "Annualised cost of borrowing cash overnight against US Treasuries. A jump can signal temporary pressure on cash supplies.",
  "Fed funds": "Effective overnight rate for unsecured borrowing between eligible institutions. It shows where short-term rates actually trade relative to the Fed’s target.",
  "RSP vs SPY": "Equal-weight return minus the regular S&P 500 return over five sessions. Positive means the average stock did better. The intraday leadership gap uses the reverse order.",
};

export function indicator(name: string) {
  return indicators[name] ?? "Compare the latest reading with the prior observation to see how this measure changed.";
}

const releases: Record<string, string> = {
  "CPI m/m": "Monthly change in consumer prices. A higher reading means faster inflation if prices are rising.",
  "Core PCE m/m": "Monthly change in consumer prices excluding food and energy. The Fed watches this for persistent inflation.",
  "PPI m/m": "Monthly change in prices producers receive. Rising prices can feed into consumer inflation.",
  "Nonfarm payrolls": "Monthly change in US jobs outside farming. A larger gain signals stronger hiring.",
  "Retail sales m/m": "Monthly change in retail spending before adjusting for inflation. Higher prices can lift sales even if volumes are flat.",
  "Job openings": "Unfilled US jobs. A decline can indicate employers are looking for fewer workers.",
  "Initial claims": "New weekly applications for unemployment benefits. A sustained increase can signal rising layoffs.",
  "Fed upper rate": "Upper limit of the Fed’s target range for overnight rates. A higher target generally raises short-term borrowing costs.",
};

export function releaseGuide(title: string) {
  const meaning = title.includes("GDP") ? "Quarterly growth in inflation-adjusted US output, expressed at an annual rate. A negative number means the economy shrank." : releases[title];
  return [meaning, "Actual is the published result. Forecast is what was expected. Previous is the prior reading. Arrows show a possible stock market reaction."].filter(Boolean).join(" ");
}

const missing = "There is no comparable pair of readings. A missing move does not mean prices were flat.";
const flat = "Little changed at the precision shown. This reading alone gives no directional signal.";

export function moveGuide(name: string, move: string | undefined, latest?: string) {
  if (!move) return missing;
  const delta = Number.parseFloat(move);
  if (!Number.isFinite(delta)) return missing;
  if (!delta) return flat;
  const up = delta > 0;
  const prefix = move + " · ";
  if (name === "High yield" || name === "Investment grade") {
    const spread = latest ? "At " + latest + ", investors demand " + (parseFloat(latest)/100).toFixed(2) + " percentage points above Treasuries. " : "";
    return prefix + spread + (up
      ? "That cushion widened. Borrowers face a bigger risk premium, which can pressure companies that need to refinance."
      : "That cushion narrowed. Credit concerns may be easing, but new buyers earn less extra yield for taking default risk.");
  }
  if (name === "Asset managers" || name === "Leveraged funds") {
    const net = parseFloat(latest ?? "");
    return prefix + (up ? "Positioning shifted toward gains. " : "Positioning shifted toward declines. ") +
      (net < 0 ? "The group is net short." : net > 0 ? "The group is net long." : "Longs and shorts balance.") +
      " This is a weekly snapshot, so check the date before comparing it with today’s market.";
  }
  if (name.startsWith("Liquidity")) return prefix + (up
    ? "More cash may be available to support risk-taking. Look for narrower credit spreads before reading this as stronger demand."
    : "Less cash may be available to support risk-taking. Widening credit spreads would add to that concern.");
  if (name.startsWith("VIX")) return prefix + (up
    ? "Options now price bigger swings. The same investment could fluctuate more even if the index ends flat."
    : "Options now price smaller swings. That suggests calmer expectations, without ruling out losses.");
  if (name.includes("yield")) return prefix + (up
    ? "New buyers can lock in a higher yield. Existing fixed-rate bonds tend to lose value, especially those with longer maturities."
    : "Existing fixed-rate bonds tend to gain value. Investors reinvesting cash now face a lower yield.");
  if (name === "SOFR" || name === "Fed funds") return prefix + (up
    ? "Overnight borrowing got more expensive. If sustained, that can raise costs on floating-rate debt."
    : "Overnight borrowing got cheaper. If sustained, that can ease costs on floating-rate debt.");
  if (name.startsWith("RSP")) return prefix + (up
    ? "The average stock beat the large-company-weighted index. A more evenly spread portfolio had an advantage."
    : "The average stock lagged. A portfolio without the biggest names may have fallen behind the index.");
  return prefix + (up ? "The broad US stock benchmark gained. Check whether equal weight kept up to see how widely gains were shared." :
    "The broad US stock benchmark fell. If equal weight held up better, the biggest companies may explain much of the weakness.");
}

export function quoteGuide(symbol:string, change:number|null, spy:number|null, stale=false) {
  if (change == null) return missing;
  const move = Number(change.toFixed(2));
  const start = (stale ? "Older trade · " : "") + (move > 0 ? "+" : "") + move.toFixed(2) + "% vs close. ";
  if (!move) return start + flat;
  const up = move > 0;
  if (symbol === "SPY") return start + (up ? "Large US stocks gained overall. Check sector breadth to see if the rally extends beyond a few leaders." : "Large US stocks lost ground overall. Check sector breadth to see how widespread the damage is.");
  if (["TLT","IEF"].includes(symbol)) return start + (up ? "Treasury holders gained as bond prices rose. Check for lower yields at similar maturities." : "Treasury holders lost ground. Rising yields can hit longer bonds particularly hard.");
  if (["HYG","LQD"].includes(symbol)) return start + (up ? "Corporate bonds gained." : "Corporate bonds fell.") + " Check the ratio to IEF. Underperformance there can point to credit concerns even on a positive day.";
  if (symbol === "GLD") return start + (up ? "Gold helped dollar-based holders. If stocks fell, it cushioned a mixed portfolio." : "Gold lost value in dollars. If stocks also fell, gold offered little protection this time.");
  if (symbol === "USO") return start + (up ? "Higher oil prices can help producers and squeeze fuel-intensive businesses." : "Lower oil prices can ease transport costs but hurt producers’ revenues.");
  if (symbol === "UUP") return start + (up ? "A stronger dollar can reduce the dollar value of overseas earnings." : "A weaker dollar can lift the dollar value of overseas earnings.");
  if (stale || spy == null) return start + (up ? "Holders saw a price gain." : "Holders saw a price loss.") + " A current comparison with the S&P 500 is unavailable.";
  const gap = Number((move - Number(spy.toFixed(2))).toFixed(2));
  if (!gap) return start + "This matched SPY, so holding more of it made little difference relative to the index.";
  return start + (gap > 0 ? "Beat" : "Trailed") + " SPY by " + Math.abs(gap).toFixed(2) + " percentage points. " +
    (gap > 0 ? "Extra exposure helped relative to the index" : "Extra exposure hurt relative to the index") +
    (gap > 0 && !up ? " by losing less." : gap < 0 && up ? " despite the gain." : ".");
}

export const storyWatch: Record<string,string> = {
  Trade:"Watch import costs and overseas sales. New restrictions can squeeze margins even when demand is strong.",
  Strategy:"Compare the market view with reported futures positions. A bank’s outlook can differ from what funds actually hold.",
  Rates:"Check the two-year yield for changes in expected borrowing costs and the ten-year yield for pressure on stock valuations.",
  Economy:"Compare the release with forecasts. Strong growth can support earnings while higher inflation can keep borrowing costs high.",
  "US equities":"Check equal weight and sector breadth to see whether the headline reflects most stocks or just a few large names.",
  Chips:"Compare SMH with QQQ to see whether chip stocks are moving differently from the wider Nasdaq-100.",
  Energy:"Compare oil futures with energy stocks. Higher oil prices can help producers while raising costs for other companies.",
  Technology:"Compare QQQ with equal weight. A few large tech stocks can move the index while most companies barely change.",
};
