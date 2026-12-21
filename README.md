# MarketPulse

A single-screen US market dashboard. It reads FRED, Alpaca IEX, CFTC reports, sentiment, news and the US economic calendar. No accounts, database, scheduled tasks or background workers.

## Run locally

Use Node.js 24 and npm. Copy .env.example to .env.local and fill in the three provider credentials. Run npm ci and npm run dev, then open http://127.0.0.1:3000.

## Deploy

See [Vercel setup](docs/deployment.md). The dashboard and the four JSON endpoints have no built-in authentication. Protect the deployment for private use.

## Verify

Run npm run lint, npm run typecheck, npm test and npm run build. To run browser tests after building, install Chromium with npx playwright install chromium and run npm run test:e2e. Browser tests use sample responses intercepted in Playwright.

## Reading the dashboard

- The five-session regime compares stocks, equal-weight performance, credit spreads and volatility on matching dates. Daily divergences can differ.
- The weekly liquidity estimate subtracts Treasury cash and overnight reverse repos from Federal Reserve assets. It is not a measure of stock purchases.
- Futures positions can reflect hedging. Explanations of managers’ motives are possibilities. Signal colours are heuristics, not forecasts.
- IEX covers one venue. Trade labels use the last eligible trade, not the last HTTP response. Live means at most one minute old, delayed means up to 20 minutes, and older trades are stale (including after close). Daily series turn stale after five calendar days and weekly series after eleven. Historical prices are unadjusted. FRED and CFTC figures follow their own publication schedules.
- Forecasts, news and sentiment depend on third-party feeds. Missing figures are shown as unavailable. Calendar times use Europe/London.


## Intraday credit stress

The HYG/IEF and LQD/IEF rows compare high-yield and investment-grade corporate bond ETFs with the 7–10 year Treasury ETF. Each percentage is the change in the price ratio since the previous close. Both must fall at least 0.10% for a rising stress signal, or rise at least 0.10% for easing, using displayed precision. This is a dashboard heuristic. Different interest-rate sensitivities, distributions and trading conditions can also move these prices. These ratios do not measure CDS prices or credit spreads.

Each pair requires matching previous close dates, current New York session trades no older than 20 minutes and trade times within five minutes of one another. Trades older than a minute show as delayed. Quotes use the existing 15-second visible-tab refresh.
