# MarketPulse security review

Reviewed on 18 December 2026. The scope covers local Trading Desk, its Next.js API and job endpoints, PostgreSQL access controls, provider credential handling, and manual CSV ingestion.

| Boundary | Verified behavior |
| --- | --- |
| Production access | With Supabase unconfigured, the dashboard redirects to the setup sign-in page and the data API returns HTTP 503. Session and job writes require their respective credentials. |
| Session lifecycle | Chrome signed in and out with real local Supabase Auth. Session cookies were HttpOnly, and sign-out cleared them and returned to the sign-in page. |
| Private records | Database tests enforce owner-scoped watchlists, alerts, and CDS reads. Users can acknowledge their own alerts while alert content stays service-managed. |
| Provider storage rights | The app checks the authorized storage flags before loading retained quotes and macro observations. Direct authenticated reads from the shared market tables and read functions are revoked. |
| Manual uploads | The upload route requires an authenticated session, an allowed origin, a CSV media type, and a body within the size and read-time bounds. Only the service can insert parsed CDS rows. Repeated IDs preserve the first record and surface conflicting data separately. |
| Scheduled jobs | The job route checks a bearer credential before accessing providers and database write methods. The production API responds with private, uncached data. |
| Dependencies | The npm advisory scan reported zero known vulnerabilities for this lockfile at review time. |

The disposable local Supabase stack applied all five migrations. Two fixture users exercised watchlist persistence, cross-user isolation, an authenticated DTCC upload, an identical retry, and a conflicting retry.

Hosted Supabase access settings and provider credentials require verification during deployment. Configure a private, pre-created user, set the canonical HTTPS origin, and keep provider and service credentials in server-side environment variables. Rate limits apply within each application process.
