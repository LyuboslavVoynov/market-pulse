# MarketPulse architecture

## Request path

The Next.js Trading Desk uses Supabase Auth sessions in HTTP-only cookies. The session proxy refreshes the session and forwards updated cookies to the request. Pages and endpoints call `getAccess()` to check verified claims. The local setup mode is limited to development with both public Supabase settings blank. User-owned writes require an authenticated Supabase session. [Supabase SSR guidance](https://supabase.com/docs/guides/auth/server-side/creating-a-client?framework=nextjs)

The dashboard orchestrator in `lib/dashboard` requests the data needed by each workspace page. Provider connectors in `lib/providers` validate and normalize market and macro data. `lib/intelligence` contains public positioning and filings adapters and the manual DTCC parser. `lib/analytics` computes results from observations that passed validation and tracks gaps in input coverage. Demo data is isolated from the normal provider path.

## Storage

A verified user session uses the publishable key and the user's access token. Row-level security governs exposed user tables. Watchlists, preferences, alert rules, alerts, and reads of imported DTCC records are scoped to the owner. Provider health is shared within the private workspace. The app checks provider storage rights and the user session before reading retained quotes or macro observations through the service client. Stock quote snapshots and separately sourced daily prices remain distinct in storage.

Server ingestion uses a separate Supabase client with a secret key and no user session. Quote upserts are unique by provider, symbol, and provider observation timestamp. Macro observations are unique by source series, observation date, and vintage date, including records where the source provides no vintage. Publication dates are preserved when provided. A revised series without a dated vintage is unsuitable for a point-in-time test.

Each quote or macro batch writes its instrument or series metadata and observations in the same transaction. Upserts preserve newer retrievals when a previously fetched batch finishes late. Watchlist replacement is atomic. Alert evaluation locks matching rules and stores a unique event per rule and observation key. Triggering and acknowledging an alert are separate timestamps.

The manual CDS path authenticates the importer and checks the CSV before service-side insertion. It stores the normalized event and parsed source row by owner and dissemination ID. Re-uploading a batch skips identical rows and reports conflicts with previously saved rows. Corrections and cancellations with their own dissemination IDs remain separate linked records. A database error can interrupt a large import between batches. Re-upload the same file to retry incomplete writes.

## Retention and protected writes

Provider quotas and usage terms control data collection. Market and macro observation persistence is opt-in through explicit storage permission flags. Fallback observations carry stale status and retain their source observation dates. The service-only `prune_marketpulse_data()` routine prunes quote snapshots after 180 days and ingestion runs after 30 days when invoked. Historical observations and user-owned records have separate retention from those operational records.

Migrations revoke default privileges before granting each role the operations used by the app. Ingestion tables and service RPCs are unavailable to dashboard sessions. Postgres integration tests exercise denied cross-user reads and writes, anonymous access, and ingestion idempotency. See the [deployment guide](deployment.md) for the platform and credential setup.
