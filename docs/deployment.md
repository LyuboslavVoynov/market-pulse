# Deploy MarketPulse on Vercel

1. Import the repository root as Next.js. Use Node.js 24, the default output directory, npm ci and npm run build.
2. In Settings → Environment Variables, set the following three server-side values for Production. Use Preview only for deployments you trust.

| Variable | Source |
| --- | --- |
| FRED_API_KEY | FRED web service key |
| ALPACA_API_KEY_ID | Alpaca API key ID with IEX market data access |
| ALPACA_API_SECRET_KEY | Matching Alpaca secret |

3. Deploy or redeploy after changing values. Do not prefix keys with NEXT_PUBLIC_ or commit .env.local. No other app settings, login, migrations, storage or cron jobs are needed.
4. Verify the root page shows stock prices and dated credit data. Inspect /api/market/summary and /api/market/pulse for partial outages. A missing provider may leave one part of the screen empty.

## Access and usage

The root page and both fixed GET endpoints are accessible to anyone who can reach the deployment. For private use, configure [Vercel Deployment Protection](https://vercel.com/docs/deployment-protection) to cover the production domain and preview URLs. Check coverage on your plan and test signed out. Before sharing data publicly, confirm display rights with each provider and consider [Vercel rate limiting](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting).

A visible tab requests both snapshots every five minutes. Refresh requests may reuse a recent snapshot. The server coalesces concurrent requests per instance and sets a one-minute Vercel CDN cache lifetime on successful snapshots. Slower sources have separate caches. Direct API requests can also trigger provider reads. Caches and provider limits are not shared across all server instances.

[Managing environment variables](https://vercel.com/docs/environment-variables/managing-environment-variables)
