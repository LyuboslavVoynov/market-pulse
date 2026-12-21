import { snapshotEndpoint } from "@/lib/dashboard/endpoint";
import { getMarketSummary } from "@/lib/dashboard/summary";

export const dynamic = "force-dynamic";
export const GET = snapshotEndpoint(getMarketSummary);
