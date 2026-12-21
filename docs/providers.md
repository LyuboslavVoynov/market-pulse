# Market data providers

## FRED and ALFRED

Set `FRED_API_KEY` in the server environment. MarketPulse uses the `series` endpoint to validate the catalog ID, metadata units, frequency and available observation window, and `series/observations` for values. Blank observations remain missing. Values stay in their reported units. Percentage-point spreads convert to basis points only when displayed or explicitly normalized. Already-normalized basis points stay unchanged. A spread with unrecognized metadata units is unavailable. Effective yields stay in percent. The unofficial liquidity proxy needs millions for WALCL and WTREGEN and billions for RRPONTSYD before those inputs are converted to a common scale.

An `asOf` historical query sets both real-time bounds on FRED to the requested date. The optional initial-release query uses ALFRED output type 4 and keeps the first available vintage date separate from the observation date. A normal FRED value and an as-of snapshot omit the original publication date when the API does not supply it. The archive's first availability date may differ from the original agency release time. The ICE BofA high-yield series began limiting FRED history to three years in April 2026. Check each credit series' actual observation window before constructing a backtest.

The default adapter retrieves FRED data only for the current request. Identical in-flight reads share the pending request. There is no stored FRED response cache. FRED's usage terms restrict API-based caching and storage, and some underlying series carry separate copyright terms. Only enable database ingestion where the required permissions cover the specific data and use. The individual series pages carry attribution, licensing and observation history information.

The economic calendar reads published release dates from `releases/dates`, including upcoming dates when FRED provides them. Date-only records have no release time or forecast. FRED warns that agency release dates may differ from when the corresponding observations become available on its service.

This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.

[Metadata docs](https://fred.stlouisfed.org/docs/api/fred/series.html) · [Observations docs](https://fred.stlouisfed.org/docs/api/fred/series_observations.html) · [ALFRED real-time periods](https://fred.stlouisfed.org/docs/api/fred/realtime_period.html) · [Release calendar docs](https://fred.stlouisfed.org/docs/api/fred/releases_dates.html) · [FRED API key](https://fred.stlouisfed.org/docs/api/api_key.html) · [FRED legal notices and terms](https://fred.stlouisfed.org/legal/) · [Example ICE BofA series](https://fred.stlouisfed.org/series/BAMLH0A0HYM2)

## Finnhub

Set `FINNHUB_API_KEY` server-side. The adapter uses the token header and documented `/quote` and `/stock/market-status` endpoints. Quote retrieval and observation times are separate. A recent value is marked Delayed as a polled snapshot, with no claim about the vendor's exact exchange feed delay. Snapshots over 20 minutes old are marked Stale, including account-provided closes if older than that cutoff. A temporary refresh failure can return the last valid snapshot with a Stale label and a refresh error. An explicit access denial removes that snapshot. Missing price, previous close, or source timestamp makes the quote unavailable. The free plan lists 60 requests per minute. Keep a personal-account deployment private to the subscriber. Finnhub's terms restrict sharing data or derived results without written permission and require deletion of data when its subscription ends. The adapter reserves at most 30 requests per rolling minute per process and reuses a short 60-second snapshot in the same process. Its budget is independent of any other account usage. Stock Candles currently requires premium entitlement and is not called.

[API docs](https://finnhub.io/docs/api) · [Personal-use pricing and limits](https://finnhub.io/pricing) · [Terms of service](https://finnhub.io/terms-of-service) · [Registration](https://finnhub.io/register)

## Alpaca IEX

Set `ALPACA_API_KEY_ID` and `ALPACA_API_SECRET_KEY` in `.env.local` using the keys from your Alpaca Paper Trading dashboard. Leave `FINNHUB_API_KEY` blank to use Alpaca for stock and ETF snapshots. The free Basic feed covers IEX trades. The app polls the latest trade and uses the prior IEX daily close for the change calculation. A trade older than 20 minutes is marked Stale. The Finnhub connection provides the separate US market-session indicator.

[Alpaca dashboard](https://app.alpaca.markets/) · [Plans and API keys](https://docs.alpaca.markets/us/docs/about-market-data-api) · [Snapshot API](https://docs.alpaca.markets/us/reference/stocksnapshots-1)

## Optional daily equity history

One provider supplies each requested series. Returned bars use completed sessions and always indicate provenance. The optional adapters do not synthesize prices and do not attach a total-return or dividend-adjusted series without a documented data field.

| Provider | Server configuration | Supported history and access |
| --- | --- | --- |
| Twelve Data | `TWELVE_DATA_API_KEY` and `TWELVE_DATA_DISPLAY_AUTHORIZED=true` | `/time_series` daily, requesting unadjusted bars. The Basic plan lists 8 credits per minute and 800 per day, with internal non-display use. Use the display setting only when entitled to the intended display. |
| FMP | `FMP_API_KEY` and `FMP_DISPLAY_AUTHORIZED=true` | `/stable/historical-price-eod/full`. Basic historically covers selected symbols under a 250-call daily budget. Display requires an appropriate agreement. Do not assume a particular account can access the requested symbol and window. |
| Alpha Vantage | `ALPHA_VANTAGE_API_KEY` | `TIME_SERIES_DAILY` compact, up to 100 recent unadjusted daily bars. The official free limit is 25 requests per day. The response does not include the dividend- and split-adjusted close. Individual personal use only unless separately licensed. |
| Alpaca IEX | `ALPACA_API_KEY_ID` and `ALPACA_API_SECRET_KEY` | Unadjusted daily bars built from IEX trades. Used when the other history providers are unavailable or unconfigured. [Historical bars API](https://docs.alpaca.markets/us/reference/stockbars) |

Each adapter has a local request budget, timeout, short retry for network and server failures, and cooldown for provider throttling. These limits and health counters apply per process. Deployments with multiple processes or a separate scheduler share provider-side account quotas.

[Twelve Data API docs](https://twelvedata.com/docs/market-data/time-series) · [Twelve Data plans](https://twelvedata.com/pricing) · [FMP EOD docs](https://site.financialmodelingprep.com/developer/docs/stable/historical-price-eod-full) · [FMP licensing and pricing](https://site.financialmodelingprep.com/pricing-plans) · [Alpha Vantage docs](https://www.alphavantage.co/documentation/#daily) · [Alpha Vantage free quota](https://www.alphavantage.co/support/) · [Alpha Vantage terms](https://www.alphavantage.co/terms_of_service/)

## Public Treasury and New York Fed data

Both direct adapters use documented public URLs and need no API key. MarketPulse keeps the data source and units attached to each series and applies a local request budget.

- New York Fed SOFR observations pair the reported effective date with its percentage rate. The effective date is separate from the date the bank publishes the value. MarketPulse displays the linked terms notice alongside these rates. The New York Fed permits automated access compatible with the service's functioning. Reference rates carry additional terms, use conditions, and a DTCC Solutions LLC data-license notice. [Markets API](https://markets.newyorkfed.org/static/docs/markets-api.html) · [Reference rate details](https://www.newyorkfed.org/markets/reference-rates/sofr) · [Terms of use](https://www.newyorkfed.org/privacy/termsofuse)
- U.S. Treasury Fiscal Data publishes the Daily Treasury Statement through its open-data API. For the modern statement layout from 18 April 2022, the official notes direct readers to the TGA Closing Balance row's `open_today_bal` value because `close_today_bal` is null. The adapter presents that daily closing cash balance in millions of US dollars. The weekly Federal Reserve balance sheet series `WTREGEN` has a different definition and frequency. [Treasury API docs](https://fiscaldata.treasury.gov/api-documentation/) · [Daily Treasury Statement field and layout notes](https://fiscaldata.treasury.gov/datasets/daily-treasury-statement/operating-cash-balance/)

## Verify public feeds

With the dev server running and demo mode disabled, the MarketPulse API provides these read endpoints. They work in local setup mode and require a workspace session in production.

| Endpoint | Query parameters |
| --- | --- |
| `/api/macro/sofr` | `limit` from 1 to 365, default 60 |
| `/api/macro/treasury-cash` | Optional `start` and `end` in `YYYY-MM-DD` format. `limit` from 1 to 365, default 60 |
| `/api/positioning/cot` | `offset`, default 0. Returns up to 200 rows and the total count. |
| `/api/providers/health` | Includes the process-local status of these three feeds. |

The macro endpoints return observations in date order, with series metadata, units, source and freshness. Check `state` for provider availability.

From the project directory, run the production CFTC, New York Fed and Treasury adapters against their public endpoints. The command makes read-only requests, omits the optional CFTC token, prints the result status and newest observation date, and exits with an error if a feed fails.

```sh
env -u CFTC_APP_TOKEN ENABLE_CFTC=true npm exec -- tsx -e '
import { getCftcPositioning } from "./lib/intelligence/cftc.ts";
import { getNyFedSofr, getTreasuryCashBalance } from "./lib/providers/public-economics.ts";
Promise.all([getCftcPositioning(), getNyFedSofr(3), getTreasuryCashBalance({ limit: 3 })])
  .then(([cftc, sofr, treasury]) => {
    const feeds = [
      ["CFTC", cftc, cftc.data[0]?.observationDate],
      ["New York Fed", sofr, sofr.data.at(-1)?.date],
      ["U.S. Treasury Fiscal Data", treasury, treasury.data.at(-1)?.date],
    ];
    for (const [source, result, latest] of feeds) {
      console.log(JSON.stringify({ source, state: result.state, rows: result.data.length, latest, message: result.message }));
    }
    if (feeds.some(([, result]) => result.state !== "ok" || !result.data.length)) process.exitCode = 1;
  })
  .catch(error => { console.error(error.message); process.exitCode = 1; });
'
```

CFTC observation dates come from the published report data. When publication dates are absent, MarketPulse keeps them unavailable for historical risk calculations that require availability dates. [CFTC reporting portal](https://publicreporting.cftc.gov/) · [CFTC reporting method](https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm)
