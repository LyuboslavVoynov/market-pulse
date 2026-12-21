# Deploy MarketPulse on Vercel

1. Import the repository root as Next.js. Use Node.js 24, the default output directory, npm ci and npm run build.
2. In Settings → Environment Variables, set the following three server-side values for Production. Use Preview only for deployments you trust.

| Variable | Source |
| --- | --- |
| FRED_API_KEY | FRED web service key |
| ALPACA_API_KEY_ID | Alpaca API key ID with IEX market data access |
| ALPACA_API_SECRET_KEY | Matching Alpaca secret |

3. Deploy or redeploy after changing values. Do not prefix keys with NEXT_PUBLIC_ or commit .env.local. No other app settings, login, migrations, storage or cron jobs are needed.
4. Verify the root page shows stock prices and dated credit data. Inspect /api/market/summary, /api/market/prices, /api/market/pulse and /api/market/calendar for partial outages. A missing provider may leave one part of the screen empty.

## Access and usage

The root page and all four fixed GET endpoints are accessible to anyone who can reach the deployment. For private use, configure [Vercel Deployment Protection](https://vercel.com/docs/deployment-protection) to cover the production domain and preview URLs. Check coverage on your plan and test signed out. Before sharing data publicly, confirm display rights with each provider and consider [Vercel rate limiting](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting).

Polling runs in visible tabs only. All refreshes are snapshots, with no scheduled jobs.

| Endpoint | Visible tab cadence | Snapshot cache |
| --- | --- | --- |
| /api/market/prices | 15 seconds for 25 IEX instruments, sector breadth and credit ratios | 5 seconds |
| /api/market/pulse | 2 minutes for news and sentiment | 60 seconds |
| /api/market/summary | 5 minutes for daily and weekly signals | 60 seconds |
| /api/market/calendar | 5 minutes, switching to 30 seconds for the first hour after a scheduled release until the actual arrives | 15 seconds |

Manual refresh can reuse a recent snapshot. Faster polling cannot accelerate publication. Weekly CFTC positions are cached for an hour. The regime, divergence signals and one-month breadth chart use completed sessions. The intraday breadth reading excludes trades older than 20 minutes. Direct requests can trigger provider reads. Per-instance request limits and caches are separate from the Vercel CDN.

[Managing environment variables](https://vercel.com/docs/environment-variables/managing-environment-variables)
