import { loadEnvConfig } from "@next/env";
import { refreshProviders, type RefreshMode } from "@/lib/services/refresh";

loadEnvConfig(process.cwd());
const requested = process.argv[2] ?? "all";
if (!["quotes", "fred", "all"].includes(requested)) {
  console.error("Choose quotes, fred, or all.");
  process.exitCode = 1;
} else {
  try {
    const mode = requested as RefreshMode;
    const result = await refreshProviders(mode, process.argv.includes("--backfill"));
    console.log(JSON.stringify(result, null, 2));
    if (result.sources.some(row => row.state === "unavailable")) process.exitCode = 1;
  } catch {
    console.error("MarketPulse refresh failed. Check provider configuration and database connectivity.");
    process.exitCode = 1;
  }
}
