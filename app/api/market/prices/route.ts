import { snapshotEndpoint } from "@/lib/dashboard/endpoint";
import { getPrices } from "@/lib/dashboard/prices";

export const dynamic = "force-dynamic";
export const GET = snapshotEndpoint(getPrices, 5_000);
