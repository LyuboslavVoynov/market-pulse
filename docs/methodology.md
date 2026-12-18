# Analytics methodology

MarketPulse monitors market conditions for informational use. Its thresholds and scores are analytical heuristics. It provides no investment advice or trading execution.

## Credit spreads and macro

- FRED ICE BofA option-adjusted spread series such as BAMLH0A0HYM2 use percentage points. One percentage point is 100 basis points. The credit table converts once and uses observation-to-observation changes.
- The unofficial liquidity proxy is Federal Reserve total assets minus the Treasury general account and overnight reverse repo. Weekly assets and Treasury balances must share the same observation date. Overnight RRP is the latest available observation on or before that date, within seven calendar days. Assets and Treasury balances are converted from millions of US dollars to billions before subtraction.
- VIX is separate from annualized realized volatility. Realized volatility uses the sample standard deviation of daily log returns, multiplied by the square root of 252. A difference between spot VIX and another spot volatility index does not describe VIX futures curves.
- Breadth rows are ETF relative-strength proxies. They join matching dates and use adjusted prices when available. With unadjusted closes, ETF distributions and splits can distort ratios, especially for fixed income.
- Correlations use matched closing dates and log returns over the selected sample. Insufficient data and constant return series produce an unavailable coefficient.

## Composite risk

The percentile model gives credit 30%, volatility 20%, macro and liquidity 20%, breadth and rotation 15%, and institutional positioning 15%. It uses trailing historical ranks excluding the observation being ranked. Credit combines broad high-yield and investment-grade spread levels with short-term widening. Volatility uses spot VIX and realized SPY volatility. The other inputs are national financial conditions, liquidity change, ETF relative-strength changes, and leveraged long positioning crowding, when available.

Available indicators are averaged within each component. Configured component weights are renormalized across the components that can be calculated. Coverage counts the available fraction of indicators within each configured weight. A score below minimum coverage is unavailable. Daily inputs older than ten calendar days and weekly inputs older than 21 calendar days are excluded. Samples with fewer than 25 historical observations are excluded by default.

The provisional regime bands are Risk-on through 25, Neutral through 50, Caution through 75, and High stress above 75. Input coverage is a measure of availability. It does not establish model accuracy.

## Positioning and company filings

- [CFTC Traders in Financial Futures, futures only](https://publicreporting.cftc.gov/Commitments-of-Traders/TFF-Futures-Only/gpe5-46if) records futures open interest and trader group holdings by observation date. MarketPulse keeps publication dates empty when exact publication dates are not supplied. Typical release schedules vary around holidays and interruptions. Open interest is the denominator for net percentage. Futures positions may reflect hedges, arbitrage, or basis trades. The current adapter covers E-mini S&P 500, Nasdaq-100 and Russell 2000, consolidated Dow, US 10-year Treasury note, Ultra US 10-year Treasury note, US dollar index, and VIX. [Disaggregated Futures Only](https://publicreporting.cftc.gov/Commitments-of-Traders/Disaggregated-Futures-Only/72hh-3qpy) supplies gold and light sweet crude positions using its own categories.
- [SEC EDGAR APIs](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) provide separate reporting periods, filing dates, and acceptance timestamps where available. Each available 13F holdings table separates shares, principal, put/call, and market value. Before 3 January 2023, Form 13F values were in thousands of dollars. Later filings report dollar values. Amendments can contain incremental rows or supersede a prior filing. Treat individual filings as filed, and do not interpret them as current trades or complete exposure. [Form 13F FAQs](https://www.sec.gov/rules-regulations/staff-guidance/frequently-asked-questions-about-form-13f)

## Corporate CDS

The manual parser imports bounded CSV reports with dissemination identifiers, action codes, execution and event timestamps, original IDs, raw fields, and optional economics. Keep capped notionals marked as capped. Preserve lifecycle messages and do not treat a correction as a new transaction. The raw fixed coupon, a generic reported price, an upfront amount, and a spread-leg field are not eligible evidence of a market CDS spread. Only a separately explicit basis-point market spread field can populate that value. Live DTCC file variants require validation with real exports. [DTCC public dissemination dashboard](https://pddata.dtcc.com/ppd/secdashboard)

To compare five-year transactions, require compatible currency, seniority, restructuring terms, verified reference identifier, and approximately five years remaining, with a default tolerance of ±0.5 years. The educational default-probability function uses flat hazard at annual spread/(1 − recovery) and reports a simplified risk-neutral approximation.

## Alerts and historical evaluation

Current crossing rules cover FRED high-yield and investment-grade stress and VIX. Each uses a stable rule-and-observation-date identifier. Where a persisted alert history is supplied, unchanged observations and repeat alerts inside the cooldown are excluded. Missing or stale inputs do not generate alerts.

The historical evaluation function requires explicit publication dates for signals. It uses the first benchmark close strictly after the date the signal was publicly available. It reports 5-, 20-, and 60-session forward returns, peak-to-trough drawdown, and annualized realized volatility only when there are enough observations. Incomplete horizons are counted separately by coverage. This evaluator does not recreate historical point-in-time signals from revised series, select trading instruments, or claim an out-of-sample validated model.

## AI infrastructure company financials

Oracle, NVIDIA and Microsoft are linked to verified SEC CIKs. The optional [EDGAR CompanyFacts API](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) provides standard US GAAP observations in USD. MarketPulse chooses the newest qualifying fiscal period and latest filed version for that period. Each balance snapshot uses one accession and one balance sheet date. Each annual income and cash flow snapshot uses a single 10-K or 10-K/A accession and a matching 350 to 385 day fiscal year. A newer amendment may leave a particular item unavailable. This current report view does not reconstruct what could have been known on an earlier date.

Cash is reported cash and cash equivalents. Debt uses the explicit combined short- and long-term debt line when available. Otherwise it adds current and noncurrent long-term debt, with short-term borrowings included only when separately reported in the same filing. A long-term-only result has a narrower debt basis than the combined line. Net debt subtracts cash from that disclosed debt basis. The comparison omits other investments and any lease or borrowing amount outside the reported concepts.

Capex is cash paid for property, plant and equipment. Free cash flow subtracts that capex from reported operating cash flow when both values come from the same report and fiscal period. Revenue uses one available standard revenue concept for that same period. Unsupported tags and ambiguous duplicate values are shown as unavailable. These values have fiscal period and filing dates and may exclude issuer-specific reporting details.
