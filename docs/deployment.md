# Run and deploy MarketPulse

## Local workspace

Install Node.js 22 or later and use npm from the MarketPulse directory.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Open [MarketPulse on localhost](http://127.0.0.1:3000). With both public Supabase settings blank, development opens a read-only workspace and shows unavailable data until providers are configured. To see illustrative data locally, set `ENABLE_DEMO_MODE=true`. Restart the server after editing `.env.local`.

To run Supabase locally, start a compatible container runtime and run `npx supabase start`. Use the printed API URL, publishable or anon key, and secret or service-role key in `.env.local`. Add a development user from Supabase Studio. [Supabase CLI setup](https://supabase.com/docs/guides/local-development/cli/getting-started)

## Supabase and private access

1. Create a Supabase project. Get its Project URL and modern publishable key from **Connect** or **Settings → API Keys**. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
2. Apply the SQL migrations in `supabase/migrations` to that project in filename order. For CLI-managed migrations, run the following commands from MarketPulse. [Supabase CLI workflow](https://supabase.com/docs/guides/local-development/cli-workflows)
   ```sh
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   npx supabase db push --dry-run --remote
   npx supabase db push --remote
   ```
3. Enable email/password authentication. Disable public sign-ups and create your account in **Authentication → Users**. Set a password and confirm the account in Supabase. MarketPulse uses password sign-in, so the app does not need an OAuth callback URL.
4. In **Authentication → URL Configuration**, set the Site URL to your canonical app URL. Add the exact local URL if you use Supabase Auth email links during development. Review Supabase email and session settings before enabling any additional users. [Supabase production checklist](https://supabase.com/docs/guides/security/production-checklist)
5. Set `SUPABASE_SECRET_KEY` for server-side ingestion, DTCC imports, and reads of authorized stored market observations. The application uses a separate administrator client for these operations. Keep this key on the server and in protected workflow secrets.

The legacy variables `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are supported for projects that still use them. Set modern credentials when available. [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys)

## Provider settings

Use `.env.example` for the provider keys and optional source configuration. For personal Finnhub use, limit access to the licensed subscriber. Enable saving market observations only within the rights granted by the data provider. `FRED_STORAGE_AUTHORIZED` and `QUOTE_STORAGE_AUTHORIZED` both default to `false`. Turning off a flag stops that source’s storage and stored-data display through the app. Follow the applicable retention terms for data already saved. [Provider capabilities](providers.md) · [FRED legal terms](https://fred.stlouisfed.org/legal/terms/) · [Finnhub terms](https://finnhub.io/terms-of-service)

## Vercel

1. Create a private GitHub repository and push the verified MarketPulse project when ready.
2. Import the repository into Vercel. Select the Next.js framework and the repository directory containing `package.json`. Use a supported Node.js runtime of at least 22.
3. Add the Supabase environment variables, provider credentials and `NEXT_PUBLIC_APP_URL` with the deployed HTTPS URL. Set a random `CRON_SECRET` if invoking admin ingestion over HTTP. Keep `ENABLE_DEMO_MODE=false`.
4. Deploy the project, open the canonical app URL, and verify that a private page redirects you to sign-in when you have no session.
5. Sign in with your Supabase account. Verify the configured providers in **Data Sources & Health**, use a permitted test observation for the initial ingestion, and confirm the source timestamp and freshness label. Sign out and verify the private pages require authentication again.

The Hobby plan has a 4.5 MB function payload limit. Import supported DTCC credit CSV reports in small files. The application caps the CSV content at 4 MB. Run larger ingestion jobs off the request path. [Vercel Functions limits](https://vercel.com/docs/functions/limitations)

## Scheduled refresh

**Refresh market data** runs from GitHub Actions. Add the repository variable `NEXT_PUBLIC_SUPABASE_URL` and the secrets `SUPABASE_SECRET_KEY`, `FRED_API_KEY`, and `FINNHUB_API_KEY` as applicable. Add the authorized storage flags as repository variables when permitted. Run the workflow manually to validate the configuration, then set `MARKETPULSE_ENABLE_SCHEDULED_INGEST=true` to enable the two weekday jobs.

The bundled jobs run at 15:37 UTC for quotes and 21:42 UTC for FRED reads. GitHub can delay schedules and private repositories draw from their included Actions minutes. Review usage in GitHub and adjust the schedule to your provider and hosting quotas. No Vercel scheduler is needed for these jobs. [GitHub scheduled events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) · [GitHub Actions billing](https://docs.github.com/en/actions/concepts/billing-and-usage)

Run the corresponding job locally with `npm run ingest:quotes` or `npm run backfill:fred`. For saved observations, verify the outcome in **Data Sources & Health**. Provider availability and storage rights determine which histories can be populated.

## Database tests

CI applies the migration history to a disposable PostgreSQL 16 database with a stub for Supabase role names and `auth.uid()`. It tests owner access, service-only writes, import replay behavior, alert deduplication, and alert acknowledgment. These tests verify the PostgreSQL rules independently of hosted session and provider credentials.

The SQL assertions in `supabase/tests/storage.sql` can also run against a disposable local Supabase instance using `psql -v ON_ERROR_STOP=1`. The test runs in a transaction that rolls back. Use the real Auth schema for that run and skip `supabase/tests/auth-stub.sql`.
