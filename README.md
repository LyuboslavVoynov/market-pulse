# MarketPulse

MarketPulse is a private US market monitoring workspace. Trading Desk brings quotes, credit spreads, macro indicators, institutional positioning, and the inputs to the risk score into one view. The default slate theme uses Helvetica Neue with system fallbacks.

## Run locally

Use Node.js 22 or newer and npm.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Open [Trading Desk](http://127.0.0.1:3000). Development can run with no provider keys and shows available public data plus gaps for unconfigured feeds. Set `ENABLE_DEMO_MODE=true` in `.env.local` to use the labelled sample snapshot. Restart the server after changing configuration.

Configure Supabase to sign in and save private watchlists, alert rules, or DTCC imports. Configure FRED for credit spreads, the economic calendar, and policy-rate history. Use Finnhub or Alpaca IEX for equity quotes, Finnhub for market status, and a supported historical provider for equity charts. New York Fed SOFR, Treasury cash balances, and CFTC positioning use public sources. Production requires Supabase authentication.

## Data and deployment

- [Provider configuration, permissions, and live checks](docs/providers.md)
- [Architecture and database boundaries](docs/architecture.md)
- [Risk, CDS, positioning, and backtesting methodology](docs/methodology.md)
- [Local Supabase, GitHub Actions, and Vercel setup](docs/deployment.md)
- [Current coverage and limitations](docs/limitations.md)
- [Security review](docs/security-review.md)

## Verification

```sh
npm run lint
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
npm run build
```

The application is for market monitoring and research. Its indicators do not guarantee future performance.
