import { snapshotEndpoint } from "@/lib/dashboard/endpoint";
import { getPulse } from "@/lib/dashboard/pulse";

export const dynamic = "force-dynamic";
export const GET = snapshotEndpoint(getPulse);
